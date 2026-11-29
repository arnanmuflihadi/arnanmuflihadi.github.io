import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const studies = [
  "project-transit.html",
  "project-pangan.html",
  "project-alphaearth-food.html",
  "project-mbr.html",
  "project-cbd.html",
  "project-bandung-cafe.html",
];
const routes = ["index.html", "portfolio.html", "atlas.html", "about.html", "contact.html", ...studies];

test("the public routes expose research, navigation and their assets before JavaScript", () => {
  for (const route of routes) {
    const html = read(route);
    assert.equal(Array.from(html.matchAll(/<h1\b/g)).length, 1, route);
    assert.equal(Array.from(html.matchAll(/<main\b/g)).length, 1, route);
    assert.ok(html.indexOf("theme-init.js") < html.indexOf("rel=\"stylesheet\""), route);
    assert.match(html, /<a[^>]*href="atlas\.html"[^>]*>Atlas<\/a>/);
    assert.doesNotMatch(html, /living-atlas-controller|experience-controller|three\.module|<canvas/);
    const ids = Array.from(html.matchAll(/\sid="([^"]+)"/g), match => match[1]);
    assert.equal(new Set(ids).size, ids.length, route);
    for (const [, href] of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      if (href.startsWith("#")) assert.ok(ids.includes(href.slice(1)), `${route}: ${href}`);
      else if (!/^[a-z]+:/i.test(href)) assert.ok(existsSync(resolve(import.meta.dirname, "..", href.split(/[?#]/)[0])), href);
    }
  }
  const home = read("index.html");
  const archive = read("portfolio.html");
  for (const study of studies) {
    const key = study.slice("project-".length, -".html".length);
    assert.ok(home.includes(`href="${study}" data-preview-link="${key}"`), study);
    assert.ok(home.includes(`data-preview-image="${key}"`), study);
    assert.ok(archive.includes(`id="atlas-${key}"`), study);
    assert.ok(archive.includes(`assets/img/editorial/studies/${key}.webp`), study);
  }
  for (const [anchor, label] of [["summary", "Summary"], ["ch-05", "Findings"], ["ch-02", "Methodology"], ["limitations", "Limitations"]]) {
    assert.ok(read("project-transit.html").includes(`href="#${anchor}">${label}`), label);
  }
});

test("theme initializes before paint from the system or a saved preference", () => {
  for (const [stored, darkSystem, expected] of [
    [null, false, "light"],
    [null, true, "dark"],
    ["light", true, "light"],
    ["dark", false, "dark"],
    ["invalid", true, "dark"],
    [new Error("storage denied"), true, "dark"],
  ]) {
    const root = { dataset: {} };
    const matchMedia = () => ({ matches: darkSystem });
    vm.runInNewContext(read("assets/js/theme-init.js"), {
      document: { documentElement: root },
      window: {
        localStorage: { getItem() { if (stored instanceof Error) throw stored; return stored; } },
        matchMedia,
      },
    });
    assert.equal(root.dataset.theme, expected);
  }
});

test("legacy project and island URLs retain their query and fragment", () => {
  function destination(path) {
    let next;
    vm.runInNewContext(read("assets/js/editorial-entry.js"), {
      URL,
      location: {
        href: new URL(path, "https://site.test/").href,
        replace(value) { next = value.pathname + value.search + value.hash; },
      },
    });
    return next;
  }
  assert.equal(destination("/"), undefined);
  assert.equal(destination("/?experience=professional&project=mbr"), undefined);
  assert.equal(destination("/index.html?project=mbr#atlas-mbr"), "/atlas-landscape.html?project=mbr#atlas-mbr");
  assert.equal(destination("/?island-review=merchant"), "/atlas-landscape.html?island-review=merchant");
  assert.match(read("assets/js/experience-controller.js"), /'atlas-landscape\.html'/);
  assert.match(read("atlas-landscape.html"), /data-living-atlas/);
});

test("both national map palettes use all 100 original cluster counts and positions", () => {
  const clusterRows = JSON.parse(read("assets/data/cbd/indonesia_all_clusters.json")).sort((a, b) => b.n_poi - a.n_poi);
  const circlePattern = /<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)" fill="([^"]+)"/g;
  const light = Array.from(read("assets/img/editorial/indonesia-light.svg").matchAll(circlePattern), match => match.slice(1));
  const dark = Array.from(read("assets/img/editorial/indonesia-dark.svg").matchAll(circlePattern), match => match.slice(1));
  assert.equal(light.length, 100);
  assert.deepEqual(light, dark);
  for (const [index, row] of clusterRows.entries()) {
    const [x, y, radius] = light[index].map(Number);
    assert.ok(Math.abs(x - (18 + (row.center_lon - 91) * 16)) <= .0051);
    assert.ok(Math.abs(y - (24 + (10 - row.center_lat) * 16)) <= .0051);
    assert.ok(Math.abs(radius - 14 * Math.sqrt(row.n_poi / clusterRows[0].n_poi)) <= .0051);
  }
});
