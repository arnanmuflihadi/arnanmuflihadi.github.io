// Merchant Citadel Q2 unit tests: quest engine, dialogue runner, quest objects, save store and content validation (node --test, no browser).
// Run from the repository root: node --test merchant-citadel-p2a/rpg/tests/rpg.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine } from '../engine.js';
import { createDialogue } from '../dialogue.js';
import { createSaveStore, validateSave, SAVE_VERSION } from '../save.js';
import { validateAll } from '../validate.js';
import { useObject } from '../objects.js';

const here = new URL('../../../../merchant-quest-assets/data/', import.meta.url);   // the published game loads quest data from here (review/region-io.mjs)
const J = (f) => JSON.parse(readFileSync(new URL(f, here), 'utf8'));
const content = J('rpg/content.json'), questFile = J('rpg/quests.json'), dlgFile = J('rpg/dialogue.json'), world = J('rpg/world.json'), people = J('npc-population.json');
const defs = { quests: questFile.quests, items: content.items, clues: content.clues, deductions: content.deductions, rep: content.rep };
const npcIds = people.npcs.map((n) => n.id);
const Q1 = 'mc.q01.price-of-bread', Q2 = 'mc.q02.missing-manifest', Q3 = 'mc.q03.guilds-verdict';
const obj = (id) => world.objects.find((o) => o.id === id);

function game() {
  const engine = createEngine(defs), dlg = createDialogue(engine, dlgFile.dialogues);
  const events = []; engine.on((e) => events.push(e));
  // talk(npc, ...choices): open the NPC's conversation and take the listed choices by id ('>' = Continue); returns the visited node ids
  const talk = (npc, ...choices) => { let v = dlg.open(npc); const nodes = [v?.node]; for (const c of choices) { if (!v) throw new Error(`${npc}: conversation ended before ${c}`); const ch = c === '>' ? '__next' : c; if (!v.choices.some((x) => x.id === ch && x.enabled)) throw new Error(`${npc}.${v.node}: no enabled choice ${c} (have ${v.choices.map((x) => x.id + (x.enabled ? '' : '!')).join(',')})`); v = dlg.choose(ch); nodes.push(v?.node); } dlg.close(); return nodes; };
  const use = (id) => useObject(engine, obj(id));
  return { engine, dlg, talk, use, events, S: () => engine.state };
}
// play Q1 to completion, telling Siti 'gondo' or 'wait'
function playQ1(g, tell = 'wait') { g.talk('siti', 'accept'); g.talk('gondo'); g.talk('usman', 'copy'); g.use('mc.obj.store-book'); g.talk('siti', tell === 'gondo' ? 'tell' : 'wait'); }
function playQ2(g, darto = 'fair') { g.talk('laksmi', 'accept'); g.engine.emit('visit', { area: 'mc.area.cargo-shed' }); g.talk('darto', darto); g.use('mc.obj.shed-sacks'); g.use('mc.obj.manifest'); g.talk('mira', 'where'); g.talk('laksmi', 'give'); }

test('content validates: no broken references, unreachable nodes or unreachable quests', () => {
  const r = validateAll({ defs, quests: questFile, dialogues: dlgFile.dialogues, world, npcIds });
  assert.deepEqual(r.errors, []);
  assert.equal(r.counts.quests, 3);
});

test('validator catches broken content', () => {
  const bad = JSON.parse(JSON.stringify({ defs, questFile, dlg: dlgFile.dialogues }));
  bad.defs.quests[0].objectives[0].npc = 'nobody'; bad.defs.quests[1].objectives.push({ id: 'o99', type: 'teleport', text: 'x' });
  bad.dlg[0].nodes.intro.choices[0].goto = 'missing-node'; bad.dlg[0].nodes.orphan = { say: 'x', end: true };
  bad.defs.quests[2].prerequisites = { quest: Q3, state: 'completed' };
  const r = validateAll({ defs: bad.defs, quests: bad.questFile, dialogues: bad.dlg, world, npcIds });
  const has = (s) => r.errors.some((e) => e.includes(s));
  assert.ok(has('unknown NPC nobody')); assert.ok(has('unknown objective type teleport')); assert.ok(has('goto missing missing-node')); assert.ok(has('node orphan is unreachable')); assert.ok(has('circular quest prerequisites'));
});

test('quest acceptance and refusal (re-offerable)', () => {
  const g = game();
  assert.equal(g.engine.questState(Q1), 'available');
  g.talk('siti', 'decline');
  assert.equal(g.engine.questState(Q1), 'declined');
  assert.deepEqual(g.talk('siti', 'accept'), ['reoffer', 'thanks']);
  assert.equal(g.engine.questState(Q1), 'active');
  assert.equal(g.S().items['mc.item.siti-receipt'], 1);
  assert.equal(g.S().tracked, Q1);
});

test('invalid action order does not progress; missing prerequisites keep a quest locked', () => {
  const g = game();
  assert.equal(g.use('mc.obj.store-book').text.startsWith("Pak Usman's store book"), true);           // reading before asking: refused, nothing given
  assert.equal(g.S().items['mc.item.store-page'], undefined);
  assert.equal(g.use('mc.obj.manifest').text.startsWith('Shipping papers'), true);                     // the manifest cannot be taken before Q2
  assert.equal(g.engine.questState(Q2), 'locked');
  assert.deepEqual(g.talk('laksmi'), ['idle']);                                                         // Laksmi does not offer Q2 yet
  g.engine.apply([{ do: 'startQuest', quest: Q2 }]); assert.equal(g.engine.questState(Q2), 'locked');   // forcing it is refused too
  g.talk('siti', 'accept'); g.talk('gondo');
  g.engine.apply([{ id: 'test:skip', do: 'completeObjective', objective: Q1 + '#o3' }]);                // o3 is still locked (needs o2): refused
  assert.equal(g.S().quests[Q1].objectives.o3, 'locked');
  g.talk('usman', 'copy'); assert.equal(g.S().quests[Q1].objectives.o3, 'active');
});

test('evidence collection builds deductions; Q1 completes with the chosen branch', () => {
  const g = game(); playQ1(g, 'gondo');
  assert.ok(g.S().clues.includes('mc.ded.not-lost'));
  assert.equal(g.engine.questState(Q1), 'completed');
  assert.equal(g.S().quests[Q1].outcome, 'told');
  assert.equal(g.S().rep.commons, 1); assert.equal(g.S().coins, 10);
  assert.equal(g.engine.questState(Q2), 'available');
});

test('dialogue branching: Darto fair vs accused changes nodes, outcome and later lines', () => {
  const a = game(); playQ1(a); a.talk('laksmi', 'accept');
  assert.deepEqual(a.talk('darto', 'fair'), ['q02', 'hint']);
  const b = game(); playQ1(b); b.talk('laksmi', 'accept');
  assert.deepEqual(b.talk('darto', 'accuse'), ['q02', 'accused']);
  for (const g of [a, b]) { g.engine.emit('visit', { area: 'mc.area.cargo-shed' }); g.use('mc.obj.shed-sacks'); g.use('mc.obj.manifest'); g.talk('mira', 'where'); g.talk('laksmi', 'give'); }
  assert.equal(a.S().quests[Q2].outcome, 'cleared'); assert.equal(b.S().quests[Q2].outcome, 'cleared-after-accusing');
  assert.equal(a.S().rep.commons, 1); assert.equal(b.S().rep.commons, -1);
  assert.ok(b.S().flags['mc.flag.darto-hurt']);
});

test('the manifest is a real collected item that is delivered (taken) exactly once', () => {
  const g = game(); playQ1(g); g.talk('laksmi', 'accept');
  assert.equal(g.use('mc.obj.manifest').gone, true);
  assert.equal(g.use('mc.obj.manifest'), null);                                                         // gone for good
  assert.equal(g.S().items['mc.item.manifest'], 1);
  g.engine.apply([{ id: 'mc.dlg.laksmi:deliver', do: 'deliver', objective: Q2 + '#o9' }]);             // too early: o9 locked -> nothing taken, id not burnt
  assert.equal(g.S().items['mc.item.manifest'], 1); assert.ok(!g.S().applied.includes('mc.dlg.laksmi:deliver'));
  g.engine.emit('visit', { area: 'mc.area.cargo-shed' }); g.talk('darto', 'fair'); g.use('mc.obj.shed-sacks'); g.talk('mira', 'where');
  assert.ok(g.S().clues.includes('mc.ded.damp-loss'));
  g.talk('laksmi', 'give');
  assert.equal(g.S().items['mc.item.manifest'], undefined);
  assert.equal(g.engine.questState(Q2), 'completed'); assert.equal(g.engine.questState(Q3), 'active');   // Q3 starts from Q2's outcome
});

test('Q3: wrong answer fails the objective, retry works; choices depend on evidence and on Q1', () => {
  const g = game(); playQ1(g, 'gondo'); playQ2(g);
  assert.deepEqual(g.talk('hartono', '>', 'w564'), ['hear', 'challenge', 'wrong']);
  assert.equal(g.S().quests[Q3].failures.o2, 1); assert.equal(g.S().quests[Q3].objectives.o2, 'active');
  let v = g.dlg.open('hartono'); assert.equal(v.node, 'retry'); v = g.dlg.choose('w600'); assert.equal(v.node, 'verdict');
  const settle = v.choices.find((c) => c.id === 'settle'); assert.equal(settle.enabled, false); assert.match(settle.reason, /Siti already knows/);
  assert.equal(v.choices.find((c) => c.id === 'expose').enabled, true);
  g.dlg.close(); g.talk('hartono', 'expose', 'drystore');
  assert.equal(g.S().quests[Q3].outcome, 'expose');
  assert.deepEqual(g.talk('siti'), ['after-verdict']);
  assert.match(createDialogue(g.engine, dlgFile.dialogues).open('siti').text, /Eight keping again/);
  assert.match(createDialogue(g.engine, dlgFile.dialogues).open('gondo').text, /cost me my good name/);
});

test('three resolution paths reach completion with different consequences', () => {
  const out = {};
  for (const [tell, verdict, remedy] of [['gondo', 'expose', 'weighhouse'], ['wait', 'settle', 'drystore'], ['wait', 'porters', null]]) {
    const g = game(); playQ1(g, tell); playQ2(g); g.talk('hartono', '>', 'w600', verdict, ...(remedy ? [remedy] : []));
    assert.equal(g.engine.questState(Q3), 'completed', verdict);
    out[verdict] = { rep: { ...g.S().rep }, coins: g.S().coins, token: g.S().items['mc.item.guild-token'], darto: createDialogue(g.engine, dlgFile.dialogues).open('darto').text };
  }
  assert.deepEqual(out.expose.rep, { guild: 0, commons: 4, growers: 0 });
  assert.deepEqual(out.settle.rep, { guild: 1, commons: 2, growers: 1 });
  assert.deepEqual(out.porters.rep, { guild: 1, commons: -1, growers: 0 });
  for (const k of Object.keys(out)) { assert.equal(out[k].coins, 50); assert.equal(out[k].token, 1); }
  assert.match(out.porters.darto, /pay for the weather/); assert.match(out.expose.darto, /drink to your ledger/);
});

test('no duplicate rewards: repeated events, re-run effects and restores never pay twice', () => {
  const g = game(); playQ1(g); playQ2(g); g.talk('hartono', '>', 'w600', 'settle', 'drystore');
  const snap = JSON.stringify(g.S());
  for (const q of defs.quests) for (const o of q.outcomes || []) g.engine.apply(o.effects || []);        // replay every outcome's effects
  g.talk('siti'); g.talk('laksmi'); g.use('mc.obj.store-book'); g.use('mc.obj.shed-sacks'); g.engine.emit('visit', { area: 'mc.area.cargo-shed' });
  const s = g.S(); assert.equal(s.coins, 50); assert.equal(s.items['mc.item.guild-token'], 1); assert.equal(s.items['mc.item.quay-pass'], 1);
  const r = createEngine(defs); r.restore(JSON.parse(snap)); r.restore(JSON.parse(snap));
  assert.equal(r.state.coins, 50); assert.deepEqual(r.state.rep, JSON.parse(snap).rep);
});

test('save and reload at every major stage restores identical, continuable state', () => {
  const mem = new Map(); const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const steps = [
    (g) => g.talk('siti', 'accept'), (g) => g.talk('gondo'), (g) => g.talk('usman', 'copy'), (g) => g.use('mc.obj.store-book'), (g) => g.talk('siti', 'wait'),
    (g) => g.talk('laksmi', 'accept'), (g) => g.engine.emit('visit', { area: 'mc.area.cargo-shed' }), (g) => g.talk('darto', 'fair'), (g) => g.use('mc.obj.shed-sacks'), (g) => g.use('mc.obj.manifest'),
    (g) => g.talk('mira', 'where'), (g) => g.talk('laksmi', 'give'), (g) => g.talk('hartono', '>', 'w400'), (g) => g.talk('hartono', 'w600', 'settle'), (g) => g.talk('hartono', 'weighhouse')];
  let g = game(); const reference = game();
  for (const [i, step] of steps.entries()) {
    step(g); step(reference);
    const store = createSaveStore(storage, { defs, now: () => '2026-11-26T00:00:00Z' });
    assert.ok(store.save(g.engine.snapshot(), { x: 1, n: 2, yaw: 0 }));
    const g2 = game(); const loaded = store.load(); assert.ok(loaded.ok, 'load at step ' + i + ' ' + JSON.stringify(loaded.errors));
    g2.engine.restore(loaded.payload.state);
    assert.deepEqual(g2.S(), g.S(), 'state differs after reload at step ' + i);
    g = g2;                                                                                            // continue playing on the reloaded game
  }
  assert.deepEqual(g.S(), reference.S());                                                               // reloading at every step == never reloading
  assert.equal(g.engine.questState(Q3), 'completed'); assert.equal(g.S().coins, 50);
});

test('corrupt or incompatible saves are kept aside and the game starts clean', () => {
  const mem = new Map(); const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const store = createSaveStore(storage, { defs });
  mem.set(store.key, '{not json'); let r = store.load(); assert.equal(r.ok, false); assert.equal(r.reason, 'corrupt'); assert.equal(mem.has(store.key), false); assert.ok([...mem.keys()].some((k) => k.includes(':corrupt:')));
  const g = game(); playQ1(g); store.save(g.engine.snapshot(), null);
  const p = JSON.parse(mem.get(store.key)); p.state.coins = -5; p.state.items['mc.item.manifest'] = 1.5; mem.set(store.key, JSON.stringify(p));
  r = store.load(); assert.equal(r.reason, 'corrupt'); assert.ok(r.errors.includes('coins') && r.errors.includes('items'));
  store.save(g.engine.snapshot(), null); const p2 = JSON.parse(mem.get(store.key)); p2.version = SAVE_VERSION + 1; mem.set(store.key, JSON.stringify(p2));
  r = store.load(); assert.equal(r.reason, 'incompatible');
  assert.deepEqual(validateSave({ schema: 'arnan-atlas-save', version: 1, island: 'merchant-citadel', state: g.engine.snapshot(), player: { x: 0, n: 0, yaw: 0 } }, defs), []);
  const payload = JSON.parse(JSON.stringify({ state: g.engine.snapshot() }));                          // nothing personal is stored
  assert.deepEqual(Object.keys(payload.state).sort(), ['applied', 'clues', 'coins', 'decisions', 'flags', 'inspected', 'items', 'quests', 'rep', 'seen', 'seq', 'tracked',
    'measurements', 'theories', 'revised', 'board'].sort());                                         // Q3-B save v2 adds the last four (still nothing personal)
});

test('deterministic: the same inputs give byte-identical state', () => {
  const a = game(), b = game(); playQ1(a, 'gondo'); playQ1(b, 'gondo'); playQ2(a, 'accuse'); playQ2(b, 'accuse');
  assert.equal(JSON.stringify(a.S()), JSON.stringify(b.S()));
  assert.deepEqual(a.events.map((e) => e.type), b.events.map((e) => e.type));
});

test('interrupted conversation resumes from the entry list without losing progress', () => {
  const g = game(); g.talk('siti', 'accept'); g.talk('gondo'); g.talk('usman', 'copy'); g.use('mc.obj.store-book');
  let v = g.dlg.open('siti'); assert.equal(v.node, 'report'); g.dlg.close();                            // walked away before answering
  assert.equal(g.engine.questState(Q1), 'active');
  v = g.dlg.open('siti'); assert.equal(v.node, 'report'); g.dlg.choose('tell');
  assert.equal(g.engine.questState(Q1), 'completed');
});
