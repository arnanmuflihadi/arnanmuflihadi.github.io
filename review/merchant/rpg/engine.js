// Merchant Citadel Q2: data-driven quest engine (pure: no three.js, no DOM, no timers, no randomness; runs in node for the unit tests).
// Quest content lives in data/rpg/*.json; this file only knows the generic rules (docs/planning/merchant-citadel/q2-quest-engine/README.md).
//
// State model (also the save payload, see save.js):
//   quests[id]   = { state: 'active' | 'declined' | 'completed', outcome, objectives: { oid: 'locked'|'active'|'done'|'failed' }, failures: { oid: n }, started, completed }
//                  (a quest with no record is 'available' when its prerequisites hold, else 'locked'; both are derived, never stored)
//   items{id: n} · clues[] (clues and deductions, in discovery order) · flags{} · decisions{key: value} · rep{track: -5..5} · coins
//   applied[]    = ids of every effect already applied: an effect with an id runs exactly once per save (no duplicate rewards, reload-safe)
//   seen[]       = dialogue nodes heard ('npc.node') · inspected[] = world objects examined · tracked = quest shown in the tracker · seq = logical clock
// Objective types: talk {npc, node?} · visit {area} · inspect {target} · collect {item, count?} · deliver {npc, item} (completed by a dialogue 'deliver'
//   effect: the item is taken and the objective done in one step) · discover {clue} · choice {key} (a dialogue decision) · all {of: [oids]} ·
//   manual (completed or failed only by effects). Every objective may have `after: [oids]` (stays locked until those are done) and `optional: true`.
// Events: talk {npc, node} · inspect {target} · visit {area}. Objectives only listen while active: actions in the wrong order do not count
//   (state-based types re-check on activation, so finding an item early is never lost).
// Q3-B (version 2, additive; Part 1 content and behaviour unchanged):
//   weigh {station, item, set, reading} event: records a measurement (identical repeats are not stored twice); a reading that matches a
//     measurement card (defs.measurementCards) holds that card for the deduction board.
//   measure {item, set?: id | [ids], reading?: [min, max]} objective: state-based, like discover (a measurement made early still counts).
//   Deductions with mode 'manual' are never formed by settle(): only the board's connect (rpg/board.js) adds them, as an ordinary addClue.
//   addTheory {theory, from} · revise {old, by} · boardAttempt {key} effects; state fields measurements[], theories{}, revised[], board{attempts}.
//   card {card} condition: the card (clue, deduction, measurement card or theory) is held.
export const ENGINE_VERSION = 2;
export const OBJECTIVE_TYPES = ['talk', 'visit', 'inspect', 'collect', 'deliver', 'discover', 'choice', 'all', 'manual', 'measure', 'condition'];   // Q3-C: 'condition' = done when its `when` holds
export const EFFECTS = ['startQuest', 'declineQuest', 'completeObjective', 'failObjective', 'deliver', 'giveItem', 'takeItem', 'addClue', 'setFlag', 'rep', 'coins', 'decide', 'track', 'toast', 'addTheory', 'revise', 'boardAttempt'];
const REP_MIN = -5, REP_MAX = 5;

export function createEngine(defs) {
  const quests = new Map(defs.quests.map((q) => [q.id, q]));
  const items = new Map((defs.items || []).map((i) => [i.id, i]));
  const clues = new Map([...(defs.clues || []), ...(defs.deductions || [])].map((c) => [c.id, c]));   // clues and deductions share one id space
  const tracks = (defs.rep || []).map((r) => r.id);
  const cards = defs.measurementCards || [], theoryDefs = new Map((defs.theories || []).map((t) => [t.id, t]));
  const listeners = new Set();
  let S = blank(), queue = [], draining = false, batch = 0, changed = false;

  function blank() { return { quests: {}, items: {}, clues: [], flags: {}, decisions: {}, rep: Object.fromEntries(tracks.map((t) => [t, 0])), coins: 0, applied: [], seen: [], inspected: [], tracked: null, seq: 0, measurements: [], theories: {}, revised: [], board: { attempts: {} } }; }
  const notify = (ev) => { changed = true; for (const f of listeners) { try { f(ev, api); } catch (e) { console.error('[rpg] listener', e); } } };
  const objDef = (qid, oid) => (quests.get(qid)?.objectives || []).find((o) => o.id === oid);
  const ref = (s) => { const i = s.lastIndexOf('#'); return [s.slice(0, i), s.slice(i + 1)]; };      // 'mc.q02.missing-manifest#o3'

  // ------------------------------------------------------------------ conditions (data, no eval)
  function questState(id) { const r = S.quests[id]; if (r) return r.state; const q = quests.get(id); if (!q) return 'unknown'; return cond(q.prerequisites) ? 'available' : 'locked'; }
  function cond(c) {
    if (!c) return true;
    if (Array.isArray(c)) return c.every(cond);
    if (c.all) return c.all.every(cond);
    if (c.any) return c.any.some(cond);
    if (c.not) return !cond(c.not);
    if ('quest' in c) { const st = questState(c.quest); if (c.state && !(Array.isArray(c.state) ? c.state.includes(st) : st === c.state)) return false; if (c.outcome && S.quests[c.quest]?.outcome !== c.outcome) return false; return true; }
    if ('objective' in c) { const [q, o] = ref(c.objective), st = S.quests[q]?.objectives?.[o] || 'locked'; if (c.failures != null && (S.quests[q]?.failures?.[o] || 0) < c.failures) return false; return c.state ? (Array.isArray(c.state) ? c.state.includes(st) : st === c.state) : true; }
    if ('flag' in c) return 'is' in c ? S.flags[c.flag] === c.is : !!S.flags[c.flag];
    if ('item' in c) return (S.items[c.item] || 0) >= (c.gte ?? 1);
    if ('clue' in c) return S.clues.includes(c.clue);
    if ('decision' in c) return 'is' in c ? S.decisions[c.decision] === c.is : (c.decision in S.decisions);
    if ('rep' in c) { const v = S.rep[c.rep] || 0; return (c.gte == null || v >= c.gte) && (c.lte == null || v <= c.lte); }
    if ('seen' in c) return S.seen.includes(c.seen);
    if ('inspected' in c) return S.inspected.includes(c.inspected);
    if ('coins' in c) return S.coins >= (c.gte ?? 0);
    if ('card' in c) return held(c.card);
    throw new Error('[rpg] unknown condition ' + JSON.stringify(c));
  }

  // ------------------------------------------------------------------ effects (each with an id runs once per save)
  function applyOne(e, src) {
    if (e.id && !e.repeat && S.applied.includes(e.id)) return false;
    let did = true;
    switch (e.do) {
      case 'startQuest': {
        const st = questState(e.quest); if (!(st === 'available' || st === 'declined')) { did = false; break; }
        const q = quests.get(e.quest); S.quests[e.quest] = { state: 'active', outcome: null, objectives: Object.fromEntries(q.objectives.map((o) => [o.id, 'locked'])), failures: {}, started: ++S.seq, completed: null };
        if (!S.tracked || S.quests[S.tracked]?.state !== 'active') S.tracked = e.quest;
        notify({ type: 'quest:started', quest: e.quest, title: q.title }); break; }
      case 'declineQuest': { if (questState(e.quest) !== 'available') { did = false; break; } S.quests[e.quest] = { state: 'declined', outcome: null, objectives: {}, failures: {}, started: null, completed: null }; notify({ type: 'quest:declined', quest: e.quest }); break; }
      case 'completeObjective': { const [q, o] = ref(e.objective); did = setObj(q, o, 'done'); break; }
      case 'failObjective': { const [q, o] = ref(e.objective); did = failObj(q, o); break; }
      case 'deliver': {                                                                     // atomic hand-over: the item leaves and the objective completes together, or neither happens
        const [q, o] = ref(e.objective); const od = objDef(q, o);
        if (S.quests[q]?.objectives?.[o] !== 'active' || !od || (S.items[od.item] || 0) < 1) { did = false; break; }
        S.items[od.item] -= 1; if (!S.items[od.item]) delete S.items[od.item]; notify({ type: 'item:lose', item: od.item, name: items.get(od.item)?.name });
        setObj(q, o, 'done'); break; }
      case 'giveItem': { const n = e.count || 1; S.items[e.item] = (S.items[e.item] || 0) + n; notify({ type: 'item:gain', item: e.item, name: items.get(e.item)?.name, count: n }); break; }
      case 'takeItem': { const n = e.count || 1; if ((S.items[e.item] || 0) < n) { did = false; break; } S.items[e.item] -= n; if (!S.items[e.item]) delete S.items[e.item]; notify({ type: 'item:lose', item: e.item, name: items.get(e.item)?.name }); break; }
      case 'addClue': { if (S.clues.includes(e.clue)) { did = false; break; } S.clues.push(e.clue); const c = clues.get(e.clue); notify({ type: c?.kind === 'deduction' ? 'deduction' : 'clue', clue: e.clue, text: c?.title || c?.text }); break; }
      case 'setFlag': S.flags[e.flag] = 'value' in e ? e.value : true; break;
      case 'rep': { const t = e.track, v0 = S.rep[t] || 0, v1 = Math.max(REP_MIN, Math.min(REP_MAX, v0 + e.delta)); S.rep[t] = v1; notify({ type: 'rep', track: t, delta: v1 - v0, value: v1 }); break; }
      case 'coins': S.coins = Math.max(0, S.coins + e.amount); notify({ type: 'coins', amount: e.amount, total: S.coins }); break;
      case 'decide': { if (e.key in S.decisions && !e.overwrite) { did = false; break; } S.decisions[e.key] = e.value; notify({ type: 'decision', key: e.key, value: e.value }); break; }
      case 'track': if (S.quests[e.quest]?.state === 'active') S.tracked = e.quest; else did = false; notify({ type: 'track', quest: e.quest }); break;
      case 'toast': notify({ type: 'toast', text: e.text, tone: e.tone }); break;
      case 'addTheory': { if (e.theory in S.theories) { did = false; break; } S.theories[e.theory] = { seq: ++S.seq, from: [...(e.from || [])] }; notify({ type: 'theory', theory: e.theory, text: theoryDefs.get(e.theory)?.title }); break; }
      case 'revise': { if (S.revised.some((r) => r.id === e.old)) { did = false; break; } S.revised.push({ id: e.old, by: e.by, seq: ++S.seq }); notify({ type: 'revised', old: e.old, by: e.by }); break; }
      case 'boardAttempt': S.board.attempts[e.key] = (S.board.attempts[e.key] || 0) + 1; changed = true; break;
      default: throw new Error('[rpg] unknown effect ' + e.do + ' in ' + src);
    }
    if (did && e.id && !e.repeat) S.applied.push(e.id);
    return did;
  }
  function apply(list, src = '?') { batch++; let n = 0; try { for (const e of list || []) if (applyOne(e, src)) n++; } finally { batch--; } if (!batch) settle(); return n; }

  function setObj(q, o, st) {
    const r = S.quests[q]; if (!r || r.state !== 'active' || !(o in r.objectives)) return false;
    if (r.objectives[o] === 'done' || r.objectives[o] === st) return false;
    if (st === 'done' && r.objectives[o] !== 'active') return false;                                 // locked objectives cannot be completed out of order
    r.objectives[o] = st; const od = objDef(q, o);
    if (st === 'done') { notify({ type: 'objective:done', quest: q, objective: o, text: od?.text, optional: !!od?.optional }); if (od?.effects) apply(od.effects, q + '#' + o); }
    return true;
  }
  function failObj(q, o) {
    const r = S.quests[q]; if (!r || r.state !== 'active' || r.objectives[o] !== 'active') return false;
    r.failures[o] = (r.failures[o] || 0) + 1; const policy = quests.get(q).failure?.retry || 'objective';
    notify({ type: 'objective:failed', quest: q, objective: o, failures: r.failures[o], retry: policy });
    if (policy === 'objective') r.objectives[o] = 'active';                                         // retry: the objective stays open, the failure is counted (dialogue reacts to it)
    else if (policy === 'quest') { r.state = 'failed'; notify({ type: 'quest:failed', quest: q }); }
    else r.objectives[o] = 'failed';
    return true;
  }

  // ------------------------------------------------------------------ events (queued, drained in arrival order, then settled once)
  function emit(type, payload = {}) {
    queue.push([type, payload]); if (draining) return; draining = true;
    try { while (queue.length) { const [t, p] = queue.shift(); handle(t, p); } } finally { draining = false; }
    settle();
  }
  function handle(t, p) {
    if (t === 'talk' && p.node) { const k = p.npc + '.' + p.node; if (!S.seen.includes(k)) S.seen.push(k); }
    if (t === 'inspect' && !S.inspected.includes(p.target)) { S.inspected.push(p.target); changed = true; }
    if (t === 'weigh') record(p);
    for (const [qid, r] of Object.entries(S.quests)) {
      if (r.state !== 'active') continue;
      for (const od of quests.get(qid)?.objectives || []) {
        if (r.objectives[od.id] !== 'active') continue;
        if ((t === 'talk' && od.type === 'talk' && od.npc === p.npc && (!od.node || od.node === p.node)) || (t === 'visit' && od.type === 'visit' && od.area === p.area)) setObj(qid, od.id, 'done');
      }
    }
  }

  // ------------------------------------------------------------------ measurements and held cards (Q3-B)
  function record(p) {
    if (typeof p.item !== 'string' || typeof p.set !== 'string' || !Number.isInteger(p.reading)) return;
    if (S.measurements.some((m) => m.item === p.item && m.set === p.set && m.reading === p.reading)) return;   // re-recording the same reading adds nothing
    const card = cards.find((c) => c.item === p.item && c.match.some((m) => m.set === p.set && p.reading >= m.reading[0] && p.reading <= m.reading[1]));
    const m = { item: p.item, set: p.set, reading: p.reading, station: String(p.station || ''), card: card ? card.id : null, seq: ++S.seq };
    S.measurements.push(m); notify({ type: 'measurement', item: m.item, set: m.set, reading: m.reading, card: m.card, text: card?.title });
  }
  function measured(od) {
    const sets = od.set == null ? null : Array.isArray(od.set) ? od.set : [od.set];
    return S.measurements.some((m) => m.item === od.item && (!sets || sets.includes(m.set)) && (!od.reading || (m.reading >= od.reading[0] && m.reading <= od.reading[1])));
  }
  function held(id) { return S.clues.includes(id) || S.measurements.some((m) => m.card === id) || id in S.theories; }

  // ------------------------------------------------------------------ settle: activation, state-based objectives, deductions, completion (to a fixed point)
  function settle() {
    for (let pass = 0; pass < 32; pass++) {
      let moved = false;
      for (const d of defs.deductions || []) if (d.mode !== 'manual' && !S.clues.includes(d.id) && d.from.every((c) => S.clues.includes(c))) { applyOne({ do: 'addClue', clue: d.id }, 'deduction'); moved = true; }
      for (const [qid, r] of Object.entries(S.quests)) {
        if (r.state !== 'active') continue; const q = quests.get(qid); if (!q) continue;
        for (const od of q.objectives) {
          const st = r.objectives[od.id];
          if (st === 'locked' && (od.after || []).every((a) => r.objectives[a] === 'done')) { r.objectives[od.id] = 'active'; moved = true; notify({ type: 'objective:active', quest: qid, objective: od.id, text: od.text, optional: !!od.optional }); }
          if (r.objectives[od.id] !== 'active') continue;
          const ok = od.type === 'collect' ? (S.items[od.item] || 0) >= (od.count || 1)
            : od.type === 'discover' ? S.clues.includes(od.clue)
            : od.type === 'choice' ? od.key in S.decisions
            : od.type === 'inspect' ? S.inspected.includes(od.target)
            : od.type === 'all' ? od.of.every((a) => r.objectives[a] === 'done')
            : od.type === 'measure' ? measured(od)
            : od.type === 'condition' ? cond(od.when)
            : false;
          if (ok && setObj(qid, od.id, 'done')) moved = true;
        }
        const required = q.objectives.filter((o) => !o.optional);
        if (required.every((o) => r.objectives[o.id] === 'done') && (!q.completeWhen || cond(q.completeWhen))) {
          const out = (q.outcomes || []).find((o) => !o.always && cond(o.when)) || null;
          r.state = 'completed'; r.outcome = out ? out.id : 'default'; r.completed = ++S.seq;
          batch++; try { if (out) for (const e of out.effects || []) applyOne(e, qid + ':' + out.id); for (const o of (q.outcomes || []).filter((x) => x.always)) for (const e of o.effects || []) applyOne(e, qid + ':always'); } finally { batch--; }
          if (S.tracked === qid) S.tracked = Object.keys(S.quests).find((k) => S.quests[k].state === 'active') || null;
          notify({ type: 'quest:completed', quest: qid, title: q.title, outcome: r.outcome, journal: out?.journal });
          moved = true;
        }
      }
      if (!moved) return;
    }
    console.warn('[rpg] settle did not converge');
  }

  // ------------------------------------------------------------------ queries for UI and dialogue
  function view(qid) {
    const q = quests.get(qid), r = S.quests[qid]; if (!q) return null;
    const objectives = q.objectives.filter((o) => !o.sub || r?.objectives?.[o.id] === 'done' || r?.objectives?.[o.id] === 'active').map((o) => ({ ...o, state: r?.objectives?.[o.id] || 'locked', failures: r?.failures?.[o.id] || 0 }));
    const out = r?.outcome ? (q.outcomes || []).find((o) => o.id === r.outcome) : null;
    return { id: qid, title: q.title, summary: q.summary, giver: q.giver, chapter: q.chapter, state: questState(qid), outcome: r?.outcome || null, journal: out?.journal || null, objectives };
  }
  function current(qid) { const v = view(qid); if (!v || v.state !== 'active') return null; return v.objectives.find((o) => o.state === 'active' && !o.optional && o.type !== 'all') || v.objectives.find((o) => o.state === 'active' && o.type !== 'all') || null; }

  function snapshot() { return JSON.parse(JSON.stringify(S)); }
  function restore(s) { S = Object.assign(blank(), JSON.parse(JSON.stringify(s))); for (const t of tracks) if (!(t in S.rep)) S.rep[t] = 0; changed = true; settle(); notify({ type: 'restored' }); }
  function reset() { S = blank(); notify({ type: 'reset' }); }

  const api = {
    defs, quests, items, clues, theoryDefs, cards, held, cond, questState, apply, emit, view, current, snapshot, restore, reset,
    on(f) { listeners.add(f); return () => listeners.delete(f); },
    get state() { return S; },
    markSeen(k) { if (!S.seen.includes(k)) { S.seen.push(k); changed = true; } },
    takeChanged() { const c = changed; changed = false; return c; },
    list(state) { return [...quests.keys()].filter((id) => !state || questState(id) === state); },
  };
  return api;
}
