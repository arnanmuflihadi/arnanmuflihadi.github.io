import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const doc = fs.readFileSync('project-transit.html', 'utf8');
const script = fs.readFileSync('assets/js/scrolly-transit-static.js', 'utf8');
const geo = JSON.parse(fs.readFileSync('maps/data/transit/kelurahan.geojson', 'utf8'));
const data = JSON.parse(fs.readFileSync('maps/data/transit/kelurahan_accessibility_60m.json', 'utf8'));
const layers = ['overview','scenario-a','scenario-b','delta','categories','hotspot','compare-a','compare-b'];
const targets = ['overview','scenario-a','scenario-b','delta','categories','hotspot','compare','synthesis'];
class Element {
  constructor(attributes = {}) {
    this.attributes = new Map(Object.entries(attributes));
    this.children = [];
    this.events = new Map();
    this.classes = new Set();
    this.classList = {
      add: (name) => this.classes.add(name),
      toggle: (name, active) => active ? this.classes.add(name) : this.classes.delete(name),
    };
    this.dataset = {};
    this.style = {setProperty: (key, value) => { this.style[key] = value; }};
    this.hidden = false;
    this.textContent = '';
    this.innerHTML = '';
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(node) { this.children.push(node); }
  addEventListener(type, callback) { this.events.set(type, callback); }
  dispatchEvent(event) { this.events.get(event.type)?.(event); }
  removeEventListener(type) { this.events.delete(type); }
}
function htmlAttrs(source) {
  return Object.fromEntries([...source.matchAll(/([\w-]+)="([^"]*)"/g)].map(match => match.slice(1)));
}
async function launch(fail = false) {
  const controls = new Map();
  const clip = new Element();
  const scrolly = new Element();
  const layerEls = layers.map(layer => new Element({'data-map-layer':layer}));
  const chapterEls = [...doc.matchAll(/<article ([^>]+data-scrolly-step[^>]+)>/g)]
    .map(match => new Element(htmlAttrs(match[1])));
  const reading = new Element();
  controls.set('[data-transit-reading]', reading);
  const query = selector => {
    if (selector === '.scrolly-static-stage' || selector.startsWith('[data-')) {
      if (!controls.has(selector)) controls.set(selector, new Element());
      return controls.get(selector);
    }
  };
  scrolly.querySelector = query;
  scrolly.querySelectorAll = query => query === '[data-scrolly-step]' ? chapterEls : layerEls;
  query('[data-transit-fallback]').hidden = false;
  query('[data-map-svg]').setAttribute('hidden', '');
  query('[data-transit-stepnav]').hidden = true;
  query('[data-transit-compare]').hidden = true;
  query('[data-transit-split]').value = '50';
  query('[data-transit-data-map]').id = 'transit-story-map';
  controls.set('[data-compare-clip]', clip);
  const window = new Element();
  window.window = window;
  window.innerHeight = 900;
  window.innerWidth = 1440;
  window.scrollY = 0;
  window.scrollTo = ({ top }) => { window.scrollY = top; };
  reading.getBoundingClientRect = () => ({ top: 500 - window.scrollY, bottom: 4500 - window.scrollY });
  chapterEls.forEach((chapter, index) => {
    chapter.getBoundingClientRect = () => ({
      top: index * 500 + 500 - window.scrollY,
      bottom: (index + 1) * 500 + 500 - window.scrollY,
    });
  });
  const document = {
    querySelector: () => scrolly,
    querySelectorAll: () => [],
    createElement: () => new Element(),
    createElementNS: () => new Element(),
  };
  const fetch = async url => ({
    ok: !fail,
    status: fail ? 404 : 200,
    json: async () => url.includes('.geojson') ? geo : data,
  });
  const context = { window, document, fetch, CustomEvent: class {constructor(type){this.type = type;}} };
  vm.createContext(context);
  const ready = new Promise(resolve => {
    scrolly.addEventListener('story:ready', resolve);
    scrolly.addEventListener('story:error', resolve);
  });
  vm.runInContext(script, context);
  await ready;
  return {query, window, layerEls, clip, chapterEls};
}

const {query, window, layerEls, clip, chapterEls} = await launch();
const story = window.transitStory;
assert.equal(story.getCount(), 8);
assert.equal(story.getState().mapReady, true);
assert.equal(query('[data-transit-stepnav]').hidden, false);
assert.equal(query('[data-transit-fallback]').hidden, true);
assert.equal(query('[data-map-svg]').hasAttribute('hidden'), false);
for (const layer of layerEls) assert.equal(layer.children.length, 261);
const chooser = query('[data-transit-stepnav]').children;
for (const [index, target] of targets.entries()) {
  assert.ok(chooser[index].textContent);
  chooser[index].dispatchEvent({type:'click'});
  assert.equal(story.getState().activeTarget, target);
  assert.equal(query('[data-transit-data-map]').getAttribute('data-map-state'), target);
  assert.equal(chapterEls[index].getAttribute('aria-current'), 'step');
  assert.equal(query('[data-transit-compare]').hidden, target !== 'compare');
  const chapter = chapterEls[index].getBoundingClientRect();
  assert.ok(chapter.top < window.innerHeight * .59 && chapter.bottom > window.innerHeight * .59);
}
chooser[6].dispatchEvent({type:'click'});
assert.match(query('[data-map-legend]').innerHTML, /Shared scenario score.*75–100/s);
query('[data-transit-split]').value = '75';
query('[data-transit-split]').dispatchEvent({type:'input'});
assert.equal(clip.getAttribute('x'), '525');
assert.equal(clip.getAttribute('width'), '175');
assert.equal(query('[data-transit-split]').getAttribute('aria-valuetext'), '75% Scenario A, 25% Scenario B');

const failure = await launch(true);
assert.equal(failure.window.transitStory.getState().mapReady, false);
assert.equal(failure.query('[data-transit-fallback]').hidden, false);
assert.equal(failure.query('[data-transit-stepnav]').hidden, true);
assert.match(failure.query('[data-map-status]').textContent, /Interactive map unavailable/);
assert.match(doc, /id="limitations"/);
assert.match(doc, /id="summary"/);
assert.match(doc, /href="#ch-05"/);
for (let n=1;n<=7;n++) assert.match(doc, new RegExp('id="ch-0' + n + '"'));
const staticSvg = fs.readFileSync('assets/img/editorial/transit-scenario-b.svg','utf8');
assert.equal(staticSvg.match(/<path /g).length, 261);
assert.equal(new Set([...staticSvg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map(match=>match[1])).size, 6);

console.log('PASS: 8 keyboard-ready chapter controls, 8 × 261 feature layers, shared comparison legend and split, data-failure fallback, static 261-path map and legacy anchors.');
