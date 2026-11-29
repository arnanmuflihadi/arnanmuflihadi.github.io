// Merchant Citadel Q3-B: deduction board rules (pure; reads the engine state, changes it only through engine effects; unit-tested in node).
// Spec: docs/planning/merchant-citadel/q3-design/04-deduction-board.md.
//   Cards: every held clue and deduction (Part 1 included, ids unchanged), every measurement (a reading that matches a measurement card is
//   that card; any other reading is a plain measurement), and every theory. Part 1's automatic deductions stay automatic.
//   connect(cards): two or three selected cards. If they satisfy a rule, the board offers its candidate conclusions; picking the right one
//   forms the deduction (addClue) or the theory (addTheory), and a rule with `revises` strikes the older conclusion through (revise; the old
//   card stays visible). Anything else explains in one line why it does not follow. Nothing is ever lost and there is no timer.
//   A theory (or Part 1's damp deduction) shows as challenged once a card that contradicts it is held.

export const TYPE_WORDS = { statement: 'a statement', record: 'a record', measurement: 'a measurement', observation: 'an observation', deduction: 'a deduction', theory: 'a theory' };

// merge the board and weighing data into the engine definitions (the same function serves the browser and the tests)
export function withQ3(defs, board, weighing) {
  return {
    ...defs,
    items: [...defs.items, ...weighing.samples.map((s) => ({ id: s.id, name: s.name, category: 'sample', text: s.text }))],
    clues: [...defs.clues, ...board.clues],
    deductions: [...(defs.deductions || []), ...board.deductions],
    theories: board.theories,
    measurementCards: weighing.measurements,
  };
}

const entryIds = (e) => (typeof e === 'string' ? [e] : e.any);

export function createBoard(engine, board, weighing) {
  const rules = board.rules || [];
  const cardDefs = new Map(weighing.measurements.map((m) => [m.id, m]));
  const theoryDefs = new Map(board.theories.map((t) => [t.id, t]));
  const sets = new Map(weighing.sets.map((s) => [s.id, s])), samples = new Map(weighing.samples.map((s) => [s.id, s]));
  const S = () => engine.state;
  const held = (id) => engine.held(id);
  const revisedBy = (id) => S().revised.find((r) => r.id === id) || null;
  const typeOf = (id) => (cardDefs.has(id) ? 'measurement' : theoryDefs.has(id) && !engine.clues.has(id) ? 'theory' : board.cardTypes[id] || (engine.clues.get(id)?.kind === 'deduction' ? 'deduction' : 'observation'));
  const titleOf = (id) => cardDefs.get(id)?.title || engine.clues.get(id)?.title || theoryDefs.get(id)?.title || id;
  const challengersOf = (id) => (theoryDefs.get(id)?.challengedBy || []).filter(held);

  function card(id, extra = {}) {
    const c = engine.clues.get(id) || cardDefs.get(id) || theoryDefs.get(id) || {};
    let type = typeOf(id), status = 'held';
    const rev = revisedBy(id), ch = theoryDefs.has(id) ? challengersOf(id) : [];
    if (theoryDefs.has(id) && (ch.length || type === 'theory')) type = 'theory';       // Part 1's damp deduction is shown as a theory once it is challenged
    if (rev) status = 'revised'; else if (ch.length) status = 'challenged';
    return { id, type, title: c.title || id, text: c.text || '', source: c.source || '', status, challengers: ch, revisedBy: rev ? rev.by : null, revisedTitle: rev ? titleOf(rev.by) : null, ...extra };
  }
  // all cards, newest first (the ledger list); measurements carry their reading and set
  function cards() {
    const out = [];
    S().clues.forEach((id, i) => out.push(card(id, { order: i })));
    for (const m of S().measurements) {
      const set = sets.get(m.set), smp = samples.get(m.item);
      const extra = { order: 1000 + m.seq, reading: m.reading, set: m.set, setName: set?.name || m.set, item: m.item, itemName: smp?.name || m.item };
      if (m.card) { if (!out.some((c) => c.id === m.card)) out.push(card(m.card, extra)); }
      else out.push({ id: 'm:' + m.seq, type: 'measurement', title: `${smp?.name || m.item}: ${m.reading} g`, text: `Balanced against ${set?.name || m.set}.`, source: '', status: 'held', challengers: [], revisedBy: null, ...extra });
    }
    for (const [id, t] of Object.entries(S().theories)) out.push(card(id, { order: 2000 + t.seq }));
    return out.sort((a, b) => b.order - a.order);
  }

  // does this selection satisfy the rule? every selected card fills a different `needs` entry and every entry is filled
  function fits(rule, ids) {
    if (ids.length !== rule.needs.length) return false;
    const used = new Set();
    const go = (k) => { if (k === rule.needs.length) return true; for (const id of ids) if (!used.has(id) && entryIds(rule.needs[k]).includes(id)) { used.add(id); if (go(k + 1)) return true; used.delete(id); } return false; };
    return go(0);
  }
  const key = (ids) => [...ids].sort().join('+');
  function attempt(k) { engine.apply([{ do: 'boardAttempt', key: k }], 'board'); }

  // step 1: which conclusions do these cards offer?
  function offers(ids) {
    ids = [...new Set(ids)];
    if (ids.length < 2) return { kind: 'none', why: 'Pick two or three cards to connect.' };
    if (ids.length > 3) return { kind: 'none', why: 'Too many cards: connect two or three at a time.' };
    if (!ids.every(held)) return { kind: 'none', why: 'You do not hold one of those cards.' };
    const r = rules.find((x) => fits(x, ids));
    if (r && held(r.result)) return { kind: 'known', id: r.result, why: `You already worked that out: ${titleOf(r.result)}.` };
    if (r) return { kind: 'offers', rule: r.result, offers: r.offers.map((o) => o.text) };
    attempt(key(ids));
    const close = rules.filter((x) => !held(x.result) && ids.every((id) => x.needs.some((e) => entryIds(e).includes(id))));
    if (close.length) {
      const miss = close[0].needs.filter((e) => !entryIds(e).some((id) => ids.includes(id)));
      if (miss.length) return { kind: 'none', why: `Close. You also need ${TYPE_WORDS[typeOf(entryIds(miss[0])[0])] || 'another card'}.`, close: close[0].result };
    }
    const types = new Set(ids.map(typeOf));
    return { kind: 'none', why: types.size === 1 && types.has('measurement') ? 'Two readings alone say what things weigh, not why.' : 'These cards do not add up to a conclusion.' };
  }

  // step 2: pick one of the offered conclusions
  function connect(ids, choice) {
    const o = offers(ids); if (o.kind !== 'offers') return o;
    const r = rules.find((x) => x.result === o.rule);
    if (choice !== r.answer) {
      attempt(r.result);
      return { kind: 'wrong', why: r.offers[choice]?.why || 'That does not follow from these cards.', hint: (S().board.attempts[r.result] || 0) >= 2 ? board.hints?.[r.result] || null : null };
    }
    const fx = r.kind === 'theory' ? [{ id: 'board:' + r.result, do: 'addTheory', theory: r.result, from: [...ids].sort() }] : [{ id: 'board:' + r.result, do: 'addClue', clue: r.result }];
    if (r.revises && held(r.revises)) fx.push({ id: 'board:revise:' + r.revises, do: 'revise', old: r.revises, by: r.result });
    engine.apply(fx, 'board');
    return { kind: r.kind, id: r.result, title: titleOf(r.result), because: r.because, revised: r.revises && revisedBy(r.revises) ? r.revises : null };
  }

  // a theory revised later: when the stronger conclusion forms first, revise the theory if it is picked up afterwards
  engine.on((ev) => { if (ev.type !== 'theory') return; const r = rules.find((x) => x.revises === ev.theory && held(x.result)); if (r && !revisedBy(ev.theory)) engine.apply([{ id: 'board:revise:' + ev.theory, do: 'revise', old: ev.theory, by: r.result }], 'board'); });

  // rules whose cards are all held but whose conclusion is not made yet (Guided hints; the reachability harness)
  function open() { return rules.filter((r) => !held(r.result) && r.needs.every((e) => entryIds(e).some(held))).map((r) => ({ result: r.result, cards: r.needs.map((e) => entryIds(e).find(held)) })); }
  function challenges() { return [...theoryDefs.keys()].filter((id) => held(id) && !revisedBy(id) && challengersOf(id).length).map((id) => ({ id, by: challengersOf(id) })); }
  return { cards, offers, connect, open, challenges, typeOf, titleOf, rules, hints: board.hints || {} };
}

// content checks for Q3 data (run with the Q2 validator at install and in the tests)
export function validateBoard(defs, board, weighing) {
  const E = [];
  const clueIds = new Set([...defs.clues.map((c) => c.id), ...(defs.deductions || []).map((d) => d.id)]);
  const cardIds = new Set(weighing.measurements.map((m) => m.id)), theoryIds = new Set(board.theories.map((t) => t.id));
  const sets = new Set(weighing.sets.map((s) => s.id)), samples = new Set(weighing.samples.map((s) => s.id));
  const known = (id) => clueIds.has(id) || cardIds.has(id) || theoryIds.has(id);
  for (const m of weighing.measurements) {
    if (!samples.has(m.item)) E.push(`measurement ${m.id}: unknown sample ${m.item}`);
    for (const x of m.match) { if (!sets.has(x.set)) E.push(`measurement ${m.id}: unknown set ${x.set}`); if (!(x.reading[0] <= x.reading[1])) E.push(`measurement ${m.id}: bad range`); }
  }
  for (const s of weighing.sets) { if (!(s.factor > 0 && s.factor <= 1.1)) E.push(`set ${s.id}: factor`); if (!s.weights.every((w) => Number.isInteger(w) && w > 0)) E.push(`set ${s.id}: weights`); }
  for (const t of board.theories) for (const c of t.challengedBy || []) if (!known(c)) E.push(`theory ${t.id}: unknown challenger ${c}`);
  for (const r of board.rules) {
    if (r.kind === 'deduction' && !(defs.deductions || []).some((d) => d.id === r.result && d.mode === 'manual')) E.push(`rule ${r.result}: not a manual deduction`);
    if (r.kind === 'theory' && !theoryIds.has(r.result)) E.push(`rule ${r.result}: unknown theory`);
    for (const e of r.needs) for (const id of entryIds(e)) if (!known(id)) E.push(`rule ${r.result}: unknown card ${id}`);
    if (!(r.needs.length >= 2 && r.needs.length <= 3)) E.push(`rule ${r.result}: needs two or three cards`);
    if (!(r.offers.length >= 3 && r.offers.length <= 4)) E.push(`rule ${r.result}: three or four offers`);
    if (!(Number.isInteger(r.answer) && r.offers[r.answer])) E.push(`rule ${r.result}: answer out of range`);
    r.offers.forEach((o, i) => { if (i !== r.answer && !o.why) E.push(`rule ${r.result}: offer ${i} has no reason`); });
    if (r.revises && !known(r.revises)) E.push(`rule ${r.result}: revises unknown ${r.revises}`);
  }
  for (const d of (defs.deductions || []).filter((x) => x.mode === 'manual')) if (!board.rules.some((r) => r.result === d.id)) E.push(`manual deduction ${d.id}: no rule forms it`);
  for (const id of Object.keys(board.cardTypes)) if (!known(id)) E.push(`card type for unknown card ${id}`);
  return E;
}
