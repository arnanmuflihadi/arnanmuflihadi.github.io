// Merchant Citadel Q3-B unit tests: balance model, engine v2 (measurements, measure objective, manual deductions, theories, revisions),
// deduction board rules, save v1 -> v2 migration, a seeded save fuzz and a reachability harness over every Part 1 end state.
// Run from the repository root: node --test merchant-citadel-p2a/rpg/tests/q3b.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine } from '../engine.js';
import { createDialogue } from '../dialogue.js';
import { createSaveStore, validateSave, SAVE_VERSION, MIGRATIONS } from '../save.js';
import { validateAll } from '../validate.js';
import { useObject } from '../objects.js';
import { createBalance, weighingIndex, sampleMass, matchCard, BALANCE } from '../weigh.js';
import { createBoard, withQ3, validateBoard } from '../board.js';
import { withPart2, withSurvey } from '../part2.js';

const here = new URL('../../../../merchant-quest-assets/data/', import.meta.url);   // the published game loads quest data from here (review/region-io.mjs)
const J = (f) => JSON.parse(readFileSync(new URL(f, here), 'utf8'));
const content = J('rpg/content.json'), questFile = J('rpg/quests.json'), dlgFile = J('rpg/dialogue.json'), world = J('rpg/world.json'), people = J('npc-population.json');
const weighing = J('rpg/weighing.json'), boardData = J('rpg/board.json');
const base = { quests: questFile.quests, items: content.items, clues: content.clues, deductions: content.deductions, rep: content.rep };
const defs = withQ3(base, boardData, weighing);
const W = weighingIndex(weighing);
const Q3 = 'mc.q03.guilds-verdict';
const obj = (id) => world.objects.find((o) => o.id === id);
const mem = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

function game(d = defs) {
  const engine = createEngine(d), dlg = createDialogue(engine, dlgFile.dialogues), board = createBoard(engine, boardData, weighing);
  const events = []; engine.on((e) => events.push(e));
  const talk = (npc, ...choices) => { let v = dlg.open(npc); for (const c of choices) { if (!v) throw new Error(`${npc}: ended before ${c}`); const ch = c === '>' ? '__next' : c; if (!v.choices.some((x) => x.id === ch && x.enabled)) return false; v = dlg.choose(ch); } dlg.close(); return true; };
  const use = (id) => useObject(engine, obj(id));
  // weigh(sample, set, labels): put the sample on the left, the listed labels of the set on the right, let the beam settle, record
  const weigh = (sample, set, labels, station = 'mc.st.weighhouse') => {
    const b = createBalance(W, { set, flags: engine.state.flags }); b.setLeft(sample);
    const ws = b.set.weights.map((w, i) => [w, i]); for (const l of labels) { const k = ws.findIndex(([w, i]) => w === l && !b.right.includes(i)); assert.ok(k >= 0, `no ${l} g piece in ${set}`); b.add(ws[k][1]); }
    b.settleNow(); for (let i = 0; i < 120; i++) b.step(1 / 60);
    const r = b.record(); if (r) engine.emit('weigh', { station, ...r }); return r;
  };
  return { engine, dlg, board, talk, use, weigh, events, S: () => engine.state };
}
function playPart1(g, { tell, darto, verdict, remedy }) {
  g.talk('siti', 'accept'); g.talk('gondo'); g.talk('usman', 'copy'); g.use('mc.obj.store-book'); g.talk('siti', tell === 'gondo' ? 'tell' : 'wait');
  g.talk('laksmi', 'accept'); g.engine.emit('visit', { area: 'mc.area.cargo-shed' }); g.talk('darto', darto); g.use('mc.obj.shed-sacks'); g.use('mc.obj.manifest'); g.talk('mira', 'where'); g.talk('laksmi', 'give');
  return g.talk('hartono', '>', 'w600', verdict, ...(remedy ? [remedy] : [])) && g.engine.questState(Q3) === 'completed';
}

// ------------------------------------------------------------------ B1: balance model
test('content: Q2 content plus Q3 data validates', () => {
  const r = validateAll({ defs, quests: questFile, dialogues: dlgFile.dialogues, world, npcIds: people.npcs.map((n) => n.id) });
  assert.deepEqual(r.errors, []);
  // Q3-C: the board now also holds Part 2 connections, so it is checked against Part 1 + Part 2 content
  const all = withSurvey(weighing, J('rpg/survey.json'));
  const merged = withPart2({ defs: withQ3(base, boardData, all), questFile, dialogues: dlgFile.dialogues, world }, J('rpg/part2.json')).defs;
  assert.deepEqual(validateBoard(merged, boardData, all), []);
});

test('balance: honest sets read true, false sets read false', () => {
  const g = game();
  assert.equal(g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', [500, 200, 200, 50, 10]).reading, 960);
  assert.equal(g.weigh('mc.sample.gondo-kilo', 'mc.set.guild', [500, 200, 200, 50, 20, 10]).reading, 980);
  assert.equal(g.weigh('mc.sample.bought-flour', 'mc.set.gondo', [1000]).reading, 1000);              // his flour on his own weights: "1 kg"
  assert.equal(g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', [1000]), null);                         // 40 g out: never balanced, nothing recorded
});

test('balance: tolerance edges, assist words, and the beam leans the right way', () => {
  const b = createBalance(W, { set: 'mc.set.coin' }); b.setLeft('mc.sample.gondo-kilo');
  for (const i of [1, 2, 3, 5, 9]) b.add(i);                                                           // 500+200+200+50+5 = 955: 5 g light, inside the 5 g tolerance
  let s = b.settleNow(); assert.equal(s.balanced, true); assert.equal(s.reading, 955);
  b.remove(9); b.add(8);                                                                               // 960: exact
  assert.equal(b.settleNow().balanced, true);
  const c = createBalance(W, { set: 'mc.set.coin' }); c.setLeft('mc.sample.gondo-kilo'); c.add(0);   // 1000 on the right: right pan down
  for (let i = 0; i < 600; i++) s = c.step(1 / 60);
  assert.equal(s.heavier, 'right'); assert.ok(s.theta < -8 * Math.PI / 180 && s.theta > -12 * Math.PI / 180, 'a 40 g gap tilts the beam 8-12 degrees');
  assert.equal(s.gap, 'about 40 g'); assert.equal(s.balanced, false);
  const d = createBalance(W, { set: 'mc.set.coin' }); d.setLeft('mc.sample.tea-tray'); for (let i = 0; i < 600; i++) s = d.step(1 / 60);
  assert.ok(Math.abs(s.theta - BALANCE.thetaMax) < 1e-3, 'clamped at the stop'); assert.equal(s.gap, 'a lot');
  assert.equal(c.add(0), false); assert.equal(c.add(99), false); assert.equal(c.add(-1), false);      // a piece is used once; no such piece
  assert.throws(() => createBalance(W, { set: 'nope' })); assert.throws(() => c.setLeft('nope'));
});

test('balance: deterministic for any frame rate', () => {
  const run = (fps) => { const b = createBalance(W, { set: 'mc.set.guild' }); b.setLeft('mc.sample.kenanga-flour'); b.add(0); let t = 0, s; while (t < 3) { s = b.step(1 / fps); t += 1 / fps; } return s.theta; };
  assert.ok(Math.abs(run(60) - run(120)) < 2e-3); assert.equal(run(60), run(60));
});

test('balance: samples change mass after the drying flag; cards match readings', () => {
  const k = W.samples.get('mc.sample.kenanga-flour');
  assert.equal(sampleMass(k, {}), 1000); assert.equal(sampleMass(k, { 'mc.flag.rack-dried': true }), 940);
  assert.equal(matchCard(weighing.measurements, { item: k.id, set: 'mc.set.coin', reading: 940 }).id, 'mc.meas.rack-flour');
  assert.equal(matchCard(weighing.measurements, { item: k.id, set: 'mc.set.gondo', reading: 940 }), null);
});

// ------------------------------------------------------------------ engine v2
test('engine v2: measurements are recorded once, earn cards, and satisfy measure objectives (even when made early)', () => {
  const quests = [...base.quests, { id: 'mc.qt.test', island: 'merchant-citadel', title: 'T', summary: 'T', objectives: [
    { id: 'o1', type: 'talk', npc: 'siti', text: 'talk' },
    { id: 'o2', type: 'measure', item: 'mc.sample.gondo-kilo', set: ['mc.set.coin', 'mc.set.guild'], reading: [950, 990], after: ['o1'], text: 'weigh' }] }];
  const g = game({ ...defs, quests });
  g.weigh('mc.sample.gondo-kilo', 'mc.set.gondo', [1000]);                                             // Gondo's set: a reading, but not the one asked for
  g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', [500, 200, 200, 50, 10]);
  g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', [500, 200, 200, 50, 10]);                             // the same reading again: not stored twice
  assert.equal(g.S().measurements.length, 2);                                                          // "1 000 g" on Gondo's set and 960 g on coin weights; the repeat is not stored
  assert.ok(g.engine.held('mc.meas.gondo-kilo-coin'));
  g.engine.apply([{ do: 'startQuest', quest: 'mc.qt.test' }]); assert.equal(g.S().quests['mc.qt.test'].objectives.o2, 'locked');
  g.engine.emit('talk', { npc: 'siti', node: 'x' });
  assert.equal(g.engine.questState('mc.qt.test'), 'completed');                                       // the early measurement counts on activation
});

test('engine v2: manual deductions are never formed automatically; Part 1 deductions still are', () => {
  const g = game(); playPart1(g, { tell: 'gondo', darto: 'fair', verdict: 'expose', remedy: 'drystore' });
  assert.ok(g.S().clues.includes('mc.ded.not-lost') && g.S().clues.includes('mc.ded.damp-loss'));
  g.engine.apply([{ id: 't1', do: 'addClue', clue: 'mc.clue.damp-is-heavier' }]);
  g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', [500, 200, 200, 50, 10]);
  assert.ok(!g.S().clues.includes('mc.ded.shaved-iron') && !g.S().clues.includes('mc.ded.dry-air'));
});

// ------------------------------------------------------------------ B3: board rules
test('board: connect offers, wrong pick explains, right pick forms the deduction; known pairs say so', () => {
  const g = game(); playPart1(g, { tell: 'wait', darto: 'fair', verdict: 'settle', remedy: 'weighhouse' });
  g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', [500, 200, 200, 50, 10]);
  const pair = ['mc.meas.gondo-kilo-coin', 'mc.clue.gondo-third'];
  assert.equal(g.board.offers(['mc.meas.gondo-kilo-coin']).kind, 'none');
  const o = g.board.offers(pair); assert.equal(o.kind, 'offers'); assert.equal(o.offers.length, 4);
  const w1 = g.board.connect(pair, 1); assert.equal(w1.kind, 'wrong'); assert.match(w1.why, /weigh more/); assert.equal(w1.hint, null);
  const w2 = g.board.connect(pair, 2); assert.equal(w2.kind, 'wrong'); assert.ok(w2.hint, 'after two wrong picks the hint line appears');
  assert.ok(!g.S().clues.includes('mc.ded.shaved-iron'));
  const ok = g.board.connect(pair, 0); assert.equal(ok.kind, 'deduction'); assert.ok(g.S().clues.includes('mc.ded.shaved-iron'));
  assert.equal(g.board.offers(pair).kind, 'known');
  const n = g.board.offers(['mc.clue.manifest-600', 'mc.clue.store-twelve']); assert.equal(n.kind, 'none'); assert.ok(n.why.length > 10);
  const close = g.board.offers(['mc.clue.six-days', 'mc.clue.damp']); assert.equal(close.kind, 'none');
});

test('board: theories, challenges and revisions keep the old card visible', () => {
  const g = game(); playPart1(g, { tell: 'wait', darto: 'accuse', verdict: 'expose', remedy: 'weighhouse' });
  g.weigh('mc.sample.bought-flour', 'mc.set.gondo', [1000]);
  const t = g.board.connect(['mc.meas.bought-flour-gondo-set', 'mc.clue.price'], 0); assert.equal(t.kind, 'theory');
  assert.equal(g.board.cards().find((c) => c.id === 'mc.thy.gondo-true').type, 'theory');
  assert.equal(g.board.challenges().length, 0, 'no challenge before a contradicting card is held');
  g.weigh('mc.sample.gondo-kilo', 'mc.set.guild', [500, 200, 200, 50, 20, 10]);
  assert.deepEqual(g.board.challenges().map((c) => c.id), ['mc.thy.gondo-true']);
  g.board.connect(['mc.meas.gondo-kilo-guild', 'mc.clue.price'], 0);
  const old = g.board.cards().find((c) => c.id === 'mc.thy.gondo-true');
  assert.equal(old.status, 'revised'); assert.equal(old.revisedBy, 'mc.ded.shaved-iron');               // struck through, still on the board

  // Part 1's damp deduction: a deduction until challenged, then a theory, then revised by Dry air
  let damp = g.board.cards().find((c) => c.id === 'mc.ded.damp-loss'); assert.equal(damp.type, 'deduction'); assert.equal(damp.status, 'held');
  g.engine.apply([{ id: 't:ratna', do: 'addClue', clue: 'mc.clue.damp-is-heavier' }]);
  damp = g.board.cards().find((c) => c.id === 'mc.ded.damp-loss'); assert.equal(damp.type, 'theory'); assert.equal(damp.status, 'challenged');
  g.weigh('mc.sample.kenanga-flour', 'mc.set.coin', [1000]);
  g.engine.apply([{ do: 'setFlag', flag: 'mc.flag.rack-dried' }]);
  g.weigh('mc.sample.kenanga-flour', 'mc.set.coin', [500, 200, 200, 20, 10, 10]);                      // 940 g
  assert.ok(g.engine.held('mc.meas.rack-flour') && g.engine.held('mc.meas.kenanga-fresh'));
  const r = g.board.connect(['mc.meas.rack-flour', 'mc.ded.damp-loss'], 0);
  assert.equal(r.kind, 'deduction'); assert.equal(r.revised, 'mc.ded.damp-loss');
  damp = g.board.cards().find((c) => c.id === 'mc.ded.damp-loss'); assert.equal(damp.status, 'revised');
  assert.ok(g.S().clues.includes('mc.ded.damp-loss'), 'the Part 1 id stays in the clues (old saves and dialogue conditions keep working)');
});

test('board: a theory picked up after the stronger conclusion is revised at once', () => {
  const g = game(); playPart1(g, { tell: 'gondo', darto: 'fair', verdict: 'porters' });
  g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', [500, 200, 200, 50, 10]); g.board.connect(['mc.meas.gondo-kilo-coin', 'mc.clue.price'], 0);
  g.weigh('mc.sample.bought-flour', 'mc.set.gondo', [1000]); g.board.connect(['mc.meas.bought-flour-gondo-set', 'mc.clue.gondo-third'], 0);
  assert.equal(g.board.cards().find((c) => c.id === 'mc.thy.gondo-true').status, 'revised');
});

test('validator rejects broken board data', () => {
  const bad = JSON.parse(JSON.stringify(boardData)); bad.rules[0].needs.push('mc.nothing'); bad.rules[1].answer = 9; bad.rules[1].offers[2].why = '';
  const d2 = { ...defs, deductions: [...defs.deductions, { id: 'mc.ded.orphan', kind: 'deduction', mode: 'manual', from: [], title: 'x' }] };
  const e = validateBoard(d2, bad, weighing);
  for (const s of ['unknown card mc.nothing', 'answer out of range', 'offer 2 has no reason', 'mc.ded.orphan: no rule forms it']) assert.ok(e.some((x) => x.includes(s)), s);
});

// ------------------------------------------------------------------ B4: save v2
test('save: every Q2 stage saved as version 1 migrates, validates, restores and plays on', () => {
  const steps = [
    (g) => g.talk('siti', 'accept'), (g) => g.talk('gondo'), (g) => g.talk('usman', 'copy'), (g) => g.use('mc.obj.store-book'), (g) => g.talk('siti', 'wait'),
    (g) => g.talk('laksmi', 'accept'), (g) => g.engine.emit('visit', { area: 'mc.area.cargo-shed' }), (g) => g.talk('darto', 'fair'), (g) => g.use('mc.obj.shed-sacks'), (g) => g.use('mc.obj.manifest'),
    (g) => g.talk('mira', 'where'), (g) => g.talk('laksmi', 'give'), (g) => g.talk('hartono', '>', 'w400'), (g) => g.talk('hartono', 'w600', 'settle'), (g) => g.talk('hartono', 'weighhouse')];
  const ref = game();
  for (const [i, step] of steps.entries()) {
    step(ref);
    const st = mem(), store = createSaveStore(st, { defs });
    const v1state = JSON.parse(JSON.stringify(ref.S())); for (const k of ['measurements', 'theories', 'revised', 'board']) delete v1state[k];   // exactly what the Q2 build wrote
    const raw = JSON.stringify({ schema: 'arnan-atlas-save', version: 1, island: 'merchant-citadel', savedAt: 'x', state: v1state, player: { x: 1, n: 2, yaw: 0 } });
    st.setItem(store.key, raw);
    const r = store.load(); assert.ok(r.ok, `stage ${i}: ${JSON.stringify(r.errors)}`); assert.equal(r.migratedFrom, 1); assert.equal(r.payload.version, 2);
    assert.ok([...st.m.keys()].some((k) => k.startsWith(store.key + ':v1:') && st.m.get(k) === raw), 'the raw v1 save is kept');
    const g = game(); g.engine.restore(r.payload.state);
    assert.deepEqual(g.S(), ref.S(), 'stage ' + i);
  }
  assert.equal(ref.engine.questState(Q3), 'completed');
});

test('save: v2 round trip is byte-identical; corrupt v2 data is quarantined, never thrown', () => {
  const g = game(); playPart1(g, { tell: 'wait', darto: 'fair', verdict: 'settle', remedy: 'drystore' });
  g.weigh('mc.sample.bought-flour', 'mc.set.gondo', [1000]); g.board.connect(['mc.meas.bought-flour-gondo-set', 'mc.clue.price'], 0);
  g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', [500, 200, 200, 50, 10]); g.board.connect(['mc.meas.gondo-kilo-coin', 'mc.clue.price'], 1);
  const st = mem(), store = createSaveStore(st, { defs, now: () => 'T' });
  store.save(g.engine.snapshot(), null); const r = store.load(); assert.ok(r.ok);
  const g2 = game(); g2.engine.restore(r.payload.state); assert.equal(JSON.stringify(g2.engine.snapshot()), JSON.stringify(g.engine.snapshot()));
  for (const [what, f] of [['measurements', (s) => { s.measurements[0].reading = 3.5; }], ['theories', (s) => { s.theories['mc.thy.nothing'] = { seq: 1, from: [] }; }],
    ['revised', (s) => { s.revised = [{ id: 5 }]; }], ['board', (s) => { s.board.attempts.x = 'many'; }], ['measurements', (s) => { s.measurements = 'x'; }]]) {
    const p = JSON.parse(JSON.stringify(r.payload)); f(p.state); st.setItem(store.key, JSON.stringify(p));
    const x = store.load(); assert.equal(x.ok, false); assert.ok(x.errors.includes(what), what + ' ' + x.errors);
  }
  assert.equal(SAVE_VERSION, 2); assert.equal(typeof MIGRATIONS[1], 'function');
});

test('save: seeded fuzz of 2 000 mutated saves never crashes the loader', () => {
  const g = game(); playPart1(g, { tell: 'gondo', darto: 'accuse', verdict: 'expose', remedy: 'weighhouse' }); g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', [500, 200, 200, 50, 10]);
  const good = { schema: 'arnan-atlas-save', version: 2, island: 'merchant-citadel', savedAt: 'x', state: g.engine.snapshot(), player: { x: 0, n: 0, yaw: 0 } };
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const junk = [null, 0, -1, 1.5, 'x', '', [], {}, true, 1e9, [1, 2], { a: 1 }, NaN];
  let rejected = 0, accepted = 0;
  for (let i = 0; i < 2000; i++) {
    const p = JSON.parse(JSON.stringify(good)); if (rnd() < 0.15) p.version = rnd() < 0.5 ? 1 : Math.floor(rnd() * 4);
    const paths = []; const walk = (o, pre) => { if (o && typeof o === 'object') for (const k of Object.keys(o)) { paths.push([...pre, k]); walk(o[k], [...pre, k]); } }; walk(p, []);
    for (let m = 0; m < 1 + Math.floor(rnd() * 3); m++) { const path = paths[Math.floor(rnd() * paths.length)]; let o = p; for (const k of path.slice(0, -1)) o = o?.[k]; if (o && typeof o === 'object') { if (rnd() < 0.2) delete o[path.at(-1)]; else o[path.at(-1)] = junk[Math.floor(rnd() * junk.length)]; } }
    const st = mem(), store = createSaveStore(st, { defs }); st.setItem(store.key, JSON.stringify(p));
    let r; assert.doesNotThrow(() => { r = store.load(); }, 'mutation ' + i);
    if (r.ok) { accepted++; const e = createEngine(defs); assert.doesNotThrow(() => e.restore(r.payload.state), 'restore ' + i); } else rejected++;
  }
  assert.ok(rejected > 1000, `most mutations are caught (${rejected} rejected, ${accepted} accepted)`);
});

// ------------------------------------------------------------------ B4: reachability over every Part 1 end state
test('reachability: from every Part 1 end state, both board deductions can form and placeholder Part 2 quests complete', () => {
  // Placeholder Part 2 quests (test only; the real Q04-Q06 arrive in Q3-C): weigh Gondo's kilogram and conclude; dry the flour and conclude.
  const ph = [
    { id: 'mc.qt.p04', island: 'merchant-citadel', title: 'P04', summary: 'placeholder', objectives: [
      { id: 'o1', type: 'measure', item: 'mc.sample.gondo-kilo', set: ['mc.set.coin', 'mc.set.guild'], text: 'weigh' },
      { id: 'o2', type: 'discover', clue: 'mc.ded.shaved-iron', after: ['o1'], text: 'conclude' }] },
    { id: 'mc.qt.p06', island: 'merchant-citadel', title: 'P06', summary: 'placeholder', objectives: [
      { id: 'o1', type: 'measure', item: 'mc.sample.kenanga-flour', reading: [935, 970], text: 'weigh dried' },
      { id: 'o2', type: 'discover', clue: 'mc.ded.dry-air', after: ['o1'], text: 'conclude' }] }];
  const d = { ...defs, quests: [...defs.quests, ...ph] };
  const seen = new Set(); let ends = 0;
  for (const tell of ['gondo', 'wait']) for (const darto of ['fair', 'accuse']) for (const [verdict, remedy] of [['expose', 'weighhouse'], ['expose', 'drystore'], ['settle', 'weighhouse'], ['settle', 'drystore'], ['porters', null]]) {
    const g = game(d); if (!playPart1(g, { tell, darto, verdict, remedy })) continue;                 // e.g. settle is closed once Siti has been told
    ends++; const S = g.S(); seen.add(JSON.stringify([S.quests[Q3].outcome, S.decisions, S.flags['mc.flag.darto-hurt'] || false]));
    for (const q of ph) g.engine.apply([{ do: 'startQuest', quest: q.id }]);
    g.weigh('mc.sample.gondo-kilo', 'mc.set.guild', [500, 200, 200, 50, 20, 10]);
    const a = g.board.open().find((x) => x.result === 'mc.ded.shaved-iron'); assert.ok(a, 'shaved-iron reachable ' + [tell, darto, verdict, remedy]);
    assert.equal(g.board.connect(a.cards, 0).kind, 'deduction');
    g.weigh('mc.sample.kenanga-flour', 'mc.set.coin', [1000]); g.engine.apply([{ do: 'setFlag', flag: 'mc.flag.rack-dried' }]); g.weigh('mc.sample.kenanga-flour', 'mc.set.coin', [500, 200, 200, 20, 10, 10]);
    const b = g.board.open().find((x) => x.result === 'mc.ded.dry-air'); assert.ok(b, 'dry-air reachable');
    const r = g.board.connect(b.cards, 0); assert.equal(r.kind, 'deduction'); assert.equal(r.revised, 'mc.ded.damp-loss');
    for (const q of ph) assert.equal(g.engine.questState(q.id), 'completed', q.id + ' ' + [tell, darto, verdict, remedy]);
  }
  assert.equal(ends, 16, 'Part 1 has 16 reachable end states (settle is closed after telling Siti)');
  assert.ok(seen.size >= 8);
});
