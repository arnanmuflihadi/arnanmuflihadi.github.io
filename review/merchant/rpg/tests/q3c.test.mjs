// Merchant Citadel Q3-C unit tests: the Part 2 storyline (Q04 Honest Iron, Q05 The Water Line, Q06 Dry Air) played through the real
// dialogue, objects, balance model, board and survey rules, from every Part 1 end state, plus wrong answers, ordering and save round trips.
// Run from the repository root: node --test merchant-citadel-p2a/rpg/tests/q3c.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine } from '../engine.js';
import { createDialogue } from '../dialogue.js';
import { createSaveStore } from '../save.js';
import { validateAll } from '../validate.js';
import { useObject, objectAvailable } from '../objects.js';
import { createBalance, weighingIndex } from '../weigh.js';
import { createBoard, withQ3, validateBoard } from '../board.js';
import { withPart2, withSurvey } from '../part2.js';
import { recordReading, markSegment, profile } from '../survey-rules.js';

const here = new URL('../../../../merchant-quest-assets/data/', import.meta.url);   // the published game loads quest data from here (review/region-io.mjs)
const J = (f) => JSON.parse(readFileSync(new URL(f, here), 'utf8'));
const content = J('rpg/content.json'), questFile = J('rpg/quests.json'), dlgFile = J('rpg/dialogue.json'), world = J('rpg/world.json'), people = J('npc-population.json');
const survey = J('rpg/survey.json'), weighing = withSurvey(J('rpg/weighing.json'), survey), boardData = J('rpg/board.json'), part2 = J('rpg/part2.json');
const base = withQ3({ quests: questFile.quests, items: content.items, clues: content.clues, deductions: content.deductions, rep: content.rep }, boardData, weighing);
const M = withPart2({ defs: base, questFile, dialogues: dlgFile.dialogues, world }, part2, { q3on: true });
const W = weighingIndex(weighing);
const [Q3, Q4, Q5, Q6] = ['mc.q03.guilds-verdict', 'mc.q04.honest-iron', 'mc.q05.water-line', 'mc.q06.dry-air'];
const objDef = (id) => M.world.objects.find((o) => o.id === id);
const mem = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

function game() {
  const engine = createEngine(M.defs), dlg = createDialogue(engine, M.dialogues), board = createBoard(engine, boardData, weighing);
  const talk = (npc, ...choices) => { let v = dlg.open(npc); for (const c of choices) { if (!v) throw new Error(`${npc}: ended before ${c}`); const ch = c === '>' ? '__next' : c; if (!v.choices.some((x) => x.id === ch && x.enabled)) { dlg.close(); return false; } v = dlg.choose(ch); } dlg.close(); return true; };
  const node = (npc) => { const v = dlg.open(npc); dlg.close(); return v?.node; };
  const use = (id) => useObject(engine, objDef(id));
  const weigh = (sample, set, labels) => {
    const b = createBalance(W, { set, flags: engine.state.flags }); b.setLeft(sample);
    const ws = b.set.weights.map((w, i) => [w, i]); for (const l of labels) { const k = ws.findIndex(([w, i]) => w === l && !b.right.includes(i)); assert.ok(k >= 0, `no ${l} g piece in ${set}`); b.add(ws[k][1]); }
    b.settleNow(); for (let i = 0; i < 120; i++) b.step(1 / 60);
    const r = b.record(); if (r) engine.emit('weigh', { station: 'test', ...r }); return r;
  };
  const connect = (result) => { const o = board.open().find((x) => x.result === result); if (!o) return null; return board.connect(o.cards, 0); };
  return { engine, dlg, board, talk, node, use, weigh, connect, S: () => engine.state };
}
function playPart1(g, { tell, darto, verdict, remedy }) {
  g.talk('siti', 'accept'); g.talk('gondo'); g.talk('usman', 'copy'); g.use('mc.obj.store-book'); g.talk('siti', tell === 'gondo' ? 'tell' : 'wait');
  g.talk('laksmi', 'accept'); g.engine.emit('visit', { area: 'mc.area.cargo-shed' }); g.talk('darto', darto); g.use('mc.obj.shed-sacks'); g.use('mc.obj.manifest'); g.talk('mira', 'where'); g.talk('laksmi', 'give');
  return g.talk('hartono', '>', 'w600', verdict, ...(remedy ? [remedy] : [])) && g.engine.questState(Q3) === 'completed';
}
const KILO_GUILD = [500, 200, 200, 50, 20, 10];        // Gondo's 960 g kilogram on guild iron reads 980
const KILO_COIN = [500, 200, 200, 50, 10];             // ... and 960 on Hendra's coin weights

// Q04 by the route the Part 1 state allows
function playQ04(g, { borrowCoins = false } = {}) {
  const S = g.S(), verdict = S.decisions['mc.q03.verdict'];
  assert.ok(g.talk('laksmi', verdict === 'expose' ? 'accept-x' : 'accept'), 'Q04 accepted');
  assert.equal(g.engine.questState(Q4), 'active');
  if (borrowCoins) assert.ok(g.talk('hendra', S.rep.commons <= -1 ? 'pay' : 'borrow'), 'Hendra lends');
  if (verdict === 'expose') assert.ok(S.items['mc.sample.gondo-kilo'], 'impounded kilogram handed over');
  else if (verdict === 'settle') {
    assert.equal(g.node('gondo'), 'q04-record'); g.talk('gondo', 'take');
    assert.ok(g.weigh('mc.sample.swapped-kilo', 'mc.set.guild', [1000, 20]), 'record kilogram balances');
    assert.equal(g.connect('mc.ded.swapped').kind, 'deduction');
    assert.equal(g.node('gondo'), 'q04-caught'); assert.ok(g.talk('gondo', 'present')); assert.ok(S.items['mc.sample.gondo-kilo'], 'real kilogram after presenting');
  } else if (S.decisions['mc.q01.tell'] === 'gondo') { assert.equal(g.node('siti'), 'q04-bag'); g.talk('siti', 'take'); }
  else { assert.ok(g.talk('gondo', 'buy'), 'bought a kilogram'); }
  if (S.items['mc.sample.gondo-kilo']) { g.weigh('mc.sample.gondo-kilo', 'mc.set.guild', KILO_GUILD); if (borrowCoins) g.weigh('mc.sample.gondo-kilo', 'mc.set.coin', KILO_COIN); }
  else g.weigh('mc.sample.bought-flour', 'mc.set.guild', KILO_GUILD);
  assert.equal(g.connect('mc.ded.shaved-iron').kind, 'deduction');
  assert.equal(g.node('laksmi'), 'q04-report'); g.talk('laksmi');
  assert.equal(g.engine.questState(Q4), 'completed');
}
function readAll(g) { for (const gauge of survey.gauges) recordReading(g.engine, survey, gauge.id, gauge.reading + 1); }
function playQ05(g, { wrongFirst = false, trace = false } = {}) {
  assert.ok(g.talk('dewi', 'accept')); assert.ok(g.S().items['mc.item.water-staff']);
  readAll(g);
  assert.equal(objectAvailable(g.engine, 'mc.obj.sluice', objDef('mc.obj.sluice')), false, 'sluice hidden before the mark');
  if (wrongFirst) { const r = markSegment(g.engine, survey, 'g3-g4'); assert.equal(r.ok, false); assert.match(r.text, /G3 and G4/); }
  assert.equal(markSegment(g.engine, survey, 'g2-g3').ok, true);
  assert.equal(objectAvailable(g.engine, 'mc.obj.sluice', objDef('mc.obj.sluice')), true, 'sluice appears');
  g.use('mc.obj.sluice'); assert.ok(g.S().clues.includes('mc.ded.stream-tapped'));
  if (trace) { g.use('mc.obj.vent1'); g.use('mc.obj.vent2'); g.use('mc.obj.vent3');
    if (g.S().decisions['mc.q02.darto'] === 'fair') g.talk('darto'); else g.talk('ayu');
    assert.ok(g.S().clues.includes('mc.ded.water-to-quay'), 'water traced to the quay'); }
  assert.equal(g.node('dewi'), 'q05-return'); g.talk('dewi');
  assert.equal(g.engine.questState(Q5), 'completed'); assert.ok(g.S().items['mc.item.annotated-chart']);
}
function startQ06(g) {
  if (g.node('ratna') === 'q06-wary') { assert.equal(g.node('sekar'), 'vouch'); g.talk('sekar'); }
  assert.equal(g.node('ratna'), 'q06-intro'); assert.ok(g.talk('ratna', 'accept'));
  const tell = g.S().decisions['mc.q01.tell']; assert.ok(g.talk('siti', tell === 'gondo' ? 'free' : 'buy'));
  g.weigh('mc.sample.kenanga-flour', 'mc.set.coin', [1000]); g.weigh('mc.sample.tea-tray', 'mc.set.coin', [1000, 500, 200, 200, 100]);
  assert.ok(objectAvailable(g.engine, 'mc.obj.rack', objDef('mc.obj.rack'))); g.use('mc.obj.rack');
}
function finishQ06(g, sluice) {
  assert.ok(g.S().flags['mc.flag.rack-dried'], 'dried overnight once the stones are read');
  g.weigh('mc.sample.kenanga-flour', 'mc.set.coin', [500, 200, 200, 20, 10, 10]); g.weigh('mc.sample.tea-tray', 'mc.set.coin', [1000, 500, 200, 100, 50, 20, 10]);
  assert.equal(g.node('ratna'), 'q06-heavier'); g.talk('ratna');
  const r = g.connect('mc.ded.dry-air'); assert.equal(r.kind, 'deduction'); assert.equal(r.revised, 'mc.ded.damp-loss');
  assert.ok(g.talk('ratna', sluice)); assert.equal(g.engine.questState(Q6), 'completed');
}

test('content: Part 1 + Q3-B + Part 2 validates with the dialogue and objects merged', () => {
  const r = validateAll({ defs: M.defs, quests: M.questFile, dialogues: M.dialogues, world: M.world, npcIds: people.npcs.map((n) => n.id) });
  assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
  assert.deepEqual(validateBoard(M.defs, boardData, weighing), []);
  assert.equal(r.counts.quests, 6);
});

test('q3 off: Part 2 quests are defined (saves stay valid) but nobody offers them', () => {
  const off = withPart2({ defs: base, questFile, dialogues: dlgFile.dialogues, world }, part2, { q3on: false });
  assert.equal(off.dialogues, dlgFile.dialogues); assert.equal(off.world, world);
  const engine = createEngine(off.defs), dlg = createDialogue(engine, off.dialogues);
  const g = { engine, dlg, talk: (npc, ...c) => { let v = dlg.open(npc); for (const x of c) { if (!v.choices.some((y) => y.id === (x === '>' ? '__next' : x))) return false; v = dlg.choose(x === '>' ? '__next' : x); } dlg.close(); return true; }, use: (id) => useObject(engine, world.objects.find((o) => o.id === id)) };
  playPart1(g, { tell: 'wait', darto: 'fair', verdict: 'settle', remedy: 'weighhouse' });
  assert.equal(engine.questState(Q4), 'available');
  const v = dlg.open('laksmi'); assert.equal(v.node, 'after'); assert.ok(!v.choices.some((c) => /accept/.test(c.id)));
});

test('Q04 settle: the swapped record kilogram, the board, presenting it to Gondo, the real kilogram', () => {
  const g = game(); assert.ok(playPart1(g, { tell: 'wait', darto: 'fair', verdict: 'settle', remedy: 'drystore' }));
  playQ04(g); assert.equal(g.S().quests[Q4].outcome, 'repaid');
  assert.ok(g.S().clues.includes('mc.ded.swapped') && g.S().clues.includes('mc.clue.file-marks'));
});

test('Q04 porters: buy flour from Gondo (2 keping) or take Siti\'s bag when she was told', () => {
  const a = game(); assert.ok(playPart1(a, { tell: 'wait', darto: 'accuse', verdict: 'porters' }));
  const c0 = a.S().coins; playQ04(a); assert.equal(a.S().quests[Q4].outcome, 'caught');
  assert.equal(a.S().coins, c0 - 2 + 20);
  const b = game(); assert.ok(playPart1(b, { tell: 'gondo', darto: 'fair', verdict: 'porters' }));
  const c1 = b.S().coins; playQ04(b); assert.equal(b.S().coins, c1 + 20, 'Siti\'s bag costs nothing');
});

test('Q04 optional: both honest sets give the 2-in-100 open question', () => {
  const g = game(); assert.ok(playPart1(g, { tell: 'gondo', darto: 'fair', verdict: 'expose', remedy: 'weighhouse' }));
  playQ04(g, { borrowCoins: true });
  assert.equal(g.S().quests[Q4].objectives.o5, 'done'); assert.ok(g.S().clues.includes('mc.clue.two-in-100'));
  assert.equal(g.S().quests[Q4].outcome, 'fined');
});

test('Q05: wrong stretch answered, sluice hidden until the right one, vent stones and the quay statement', () => {
  const g = game(); assert.ok(playPart1(g, { tell: 'wait', darto: 'fair', verdict: 'settle', remedy: 'weighhouse' })); playQ04(g);
  assert.equal(g.node('mira'), 'q04-hint');
  assert.ok(g.talk('dewi', 'accept'));
  recordReading(g.engine, survey, 'mc.gauge.g2', -2);
  assert.equal(markSegment(g.engine, survey, 'g2-g3').ok, false, 'needs both ends read');
  recordReading(g.engine, survey, 'mc.gauge.g3', -40);                                          // a bad reading: kept, but no card
  assert.equal(profile(g.engine, survey).find((p) => p.id === 'mc.gauge.g3').card, false);
  recordReading(g.engine, survey, 'mc.gauge.g3', -27);
  assert.equal(g.S().quests[Q5].objectives.g3, 'done');
  const w = markSegment(g.engine, survey, 'g1-g2'); assert.equal(w.ok, false);                  // G1 not read yet
  readAll(g);
  assert.match(markSegment(g.engine, survey, 'g4-g5').text, /G4 to G5/); assert.equal(g.S().quests[Q5].objectives.o2, 'active');
  assert.equal(markSegment(g.engine, survey, 'g2-g3').ok, true); assert.equal(g.S().quests[Q5].objectives.o2, 'done');
  g.use('mc.obj.sluice'); g.use('mc.obj.vent1'); g.talk('darto');
  assert.ok(g.S().clues.includes('mc.ded.water-to-quay'));
  g.talk('dewi'); assert.equal(g.S().quests[Q5].outcome, 'traced');
});

test('Q06 order: the rack only dries once the gauge stones are read; Ratna needs Nyai Sekar while Growers is low', () => {
  const g = game(); assert.ok(playPart1(g, { tell: 'wait', darto: 'accuse', verdict: 'porters' })); playQ04(g);
  if (g.S().rep.growers <= 0) assert.equal(g.node('ratna'), 'q06-wary');
  startQ06(g);
  assert.equal(g.S().flags['mc.flag.rack-dried'], undefined, 'no stones read yet: still fresh');
  assert.equal(g.weigh('mc.sample.kenanga-flour', 'mc.set.coin', [500, 200, 200, 20, 10, 10]), null, 'fresh flour does not balance at 940');
  g.talk('dewi', 'accept'); readAll(g);
  assert.ok(g.S().flags['mc.flag.rack-dried']);
  g.weigh('mc.sample.kenanga-flour', 'mc.set.coin', [500, 200, 200, 20, 10, 10]); g.weigh('mc.sample.tea-tray', 'mc.set.coin', [1000, 500, 200, 100, 50, 20, 10]);
  g.talk('ratna'); assert.equal(g.connect('mc.ded.dry-air').kind, 'deduction');
  assert.equal(g.node('ratna'), 'q06-sluice'); assert.equal(g.talk('ratna', 'open'), false, 'no sluice choice before the stream is understood');
  markSegment(g.engine, survey, 'g2-g3'); g.use('mc.obj.sluice'); g.talk('dewi');
  assert.ok(g.talk('ratna', 'hartono')); assert.equal(g.S().quests[Q6].outcome, 'hartono');
  assert.equal(g.node('hartono'), 'q06-sluice');
});

test('reachability: every Part 1 end state reaches all three Part 2 conclusions and every sluice outcome', () => {
  let ends = 0; const outcomes = { q4: new Set(), q5: new Set(), q6: new Set() };
  const sluices = ['open', 'assembly', 'hartono'];
  for (const tell of ['gondo', 'wait']) for (const darto of ['fair', 'accuse']) for (const [verdict, remedy] of [['expose', 'weighhouse'], ['expose', 'drystore'], ['settle', 'weighhouse'], ['settle', 'drystore'], ['porters', null]]) {
    const g = game(); if (!playPart1(g, { tell, darto, verdict, remedy })) continue;
    const sluice = sluices[ends % 3]; ends++;
    playQ04(g, { borrowCoins: ends % 2 === 0 });
    playQ05(g, { wrongFirst: ends % 2 === 1, trace: ends % 3 !== 0 });
    startQ06(g); finishQ06(g, sluice);
    const S = g.S();
    for (const c of ['mc.ded.shaved-iron', 'mc.ded.stream-tapped', 'mc.ded.dry-air']) assert.ok(S.clues.includes(c), `${c} for ${[tell, darto, verdict, remedy]}`);
    assert.ok(S.revised.some((r) => r.id === 'mc.ded.damp-loss'));
    assert.equal(!!S.flags['mc.flag.sluice-open'], sluice === 'open');
    outcomes.q4.add(S.quests[Q4].outcome); outcomes.q5.add(S.quests[Q5].outcome); outcomes.q6.add(S.quests[Q6].outcome);
    assert.ok(S.coins >= 0 && Object.values(S.rep).every((v) => Number.isInteger(v)));
  }
  assert.equal(ends, 16);
  assert.deepEqual([...outcomes.q4].sort(), ['caught', 'fined', 'repaid']);
  assert.deepEqual([...outcomes.q5].sort(), ['charted', 'traced']);
  assert.deepEqual([...outcomes.q6].sort(), ['assembly', 'hartono', 'opened']);
});

test('save: Part 2 progress round-trips mid-quest and at the end; a Part 1 save still loads', () => {
  const g = game(); assert.ok(playPart1(g, { tell: 'gondo', darto: 'fair', verdict: 'expose', remedy: 'drystore' }));
  const st = mem(), store = createSaveStore(st, { defs: M.defs });
  assert.ok(store.save(g.engine.snapshot(), { x: 0, n: 0, yaw: 0 }));
  const p1 = createEngine(M.defs); const l1 = store.load(); assert.equal(l1.ok, true); p1.restore(l1.payload.state); assert.equal(p1.questState(Q4), 'available');
  playQ04(g); g.talk('dewi', 'accept'); recordReading(g.engine, survey, 'mc.gauge.g1', 0); recordReading(g.engine, survey, 'mc.gauge.g2', -2); markSegment(g.engine, survey, 'g1-g2');
  assert.ok(store.save(g.engine.snapshot(), { x: 1, n: 2, yaw: 0 }));
  const e2 = createEngine(M.defs); const l2 = store.load(); assert.equal(l2.ok, true); e2.restore(l2.payload.state);
  assert.deepEqual(e2.snapshot(), g.engine.snapshot());
  assert.equal(e2.state.decisions['mc.q05.segment'], 'g1-g2');
});
