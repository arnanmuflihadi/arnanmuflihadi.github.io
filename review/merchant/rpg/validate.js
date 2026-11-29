// Merchant Citadel Q2: content validator (pure). Run at install (errors go to the console and P2A.rpg.validation) and in the unit tests.
// Checks: island-namespaced unique ids · objective types and references (NPCs, items, clues, objects, areas, `after`, `all.of`) · conditions
// reference things that exist · effect ids unique across all content · startQuest / objective references · every quest can be started by
// something and its prerequisites are not circular · dialogue entries / gotos / choicesFrom exist, every node is reachable, every node can end
// · choice objectives have a dialogue choice that decides their key · deductions are built from known clues.
import { OBJECTIVE_TYPES, EFFECTS } from './engine.js';

export function validateAll({ defs, quests, dialogues, world, npcIds }) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  const qmap = new Map(defs.quests.map((q) => [q.id, q]));
  const items = new Set(defs.items.map((i) => i.id)), clues = new Set([...defs.clues.map((c) => c.id), ...(defs.deductions || []).map((d) => d.id)]);
  const objects = new Set((world?.objects || []).map((o) => o.id)), areas = new Set((quests?.areas || []).map((a) => a.id));
  const npcs = npcIds ? new Set(npcIds) : null, tracks = new Set((defs.rep || []).map((r) => r.id));
  const effectIds = new Map(), flagsSet = new Set(), decided = new Map(), started = new Set();
  const seen = (arr, what) => { const s = new Set(); for (const x of arr) { if (s.has(x)) E(`duplicate ${what} id ${x}`); s.add(x); } };
  seen(defs.quests.map((q) => q.id), 'quest'); seen(defs.items.map((i) => i.id), 'item'); seen([...clues], 'clue'); if (npcIds) seen(npcIds, 'NPC');
  for (const id of [...qmap.keys(), ...items, ...clues, ...objects, ...areas]) if (!/^mc\./.test(id)) E(`id ${id} is not namespaced to the island (mc.)`);
  const objRef = (s) => { const i = s.lastIndexOf('#'); return [s.slice(0, i), s.slice(i + 1)]; };
  const checkObjRef = (s, where) => { const [q, o] = objRef(s); if (!qmap.has(q)) E(`${where}: unknown quest ${q}`); else if (!qmap.get(q).objectives.some((x) => x.id === o)) E(`${where}: unknown objective ${s}`); };

  function cond(c, where) {
    if (!c) return; if (Array.isArray(c)) return c.forEach((x) => cond(x, where));
    if (c.all) return c.all.forEach((x) => cond(x, where)); if (c.any) return c.any.forEach((x) => cond(x, where)); if (c.not) return cond(c.not, where);
    if ('quest' in c) { if (!qmap.has(c.quest)) E(`${where}: condition on unknown quest ${c.quest}`); else if (c.outcome && !(qmap.get(c.quest).outcomes || []).some((o) => o.id === c.outcome)) E(`${where}: unknown outcome ${c.outcome}`); return; }
    if ('objective' in c) return checkObjRef(c.objective, where);
    if ('item' in c) { if (!items.has(c.item)) E(`${where}: unknown item ${c.item}`); return; }
    if ('clue' in c) { if (!clues.has(c.clue)) E(`${where}: unknown clue ${c.clue}`); return; }
    if ('rep' in c) { if (!tracks.has(c.rep)) E(`${where}: unknown reputation track ${c.rep}`); return; }
    if ('inspected' in c) { if (!objects.has(c.inspected)) E(`${where}: unknown object ${c.inspected}`); return; }
    if ('card' in c) { if (!clues.has(c.card) && !(defs.measurementCards || []).some((m) => m.id === c.card) && !(defs.theories || []).some((t) => t.id === c.card)) E(`${where}: unknown card ${c.card}`); return; }   // Q3-B
    if ('flag' in c || 'decision' in c || 'seen' in c || 'coins' in c) return;               // flags / decisions checked against producers below
    E(`${where}: unknown condition ${JSON.stringify(c)}`);
  }
  const condRefs = []; const collect = (c, where) => { if (!c) return; if (Array.isArray(c)) return c.forEach((x) => collect(x, where)); if (c.all) return c.all.forEach((x) => collect(x, where)); if (c.any) return c.any.forEach((x) => collect(x, where)); if (c.not) return collect(c.not, where); condRefs.push([c, where]); };
  function effects(list, where) {
    for (const e of list || []) {
      if (!EFFECTS.includes(e.do)) { E(`${where}: unknown effect ${e.do}`); continue; }
      if (e.id) { if (effectIds.has(e.id)) E(`${where}: effect id ${e.id} also used at ${effectIds.get(e.id)}`); effectIds.set(e.id, where); }
      else if (['giveItem', 'coins', 'rep', 'addClue', 'deliver', 'completeObjective'].includes(e.do)) E(`${where}: ${e.do} needs an id (exactly-once rewards)`);
      if ((e.do === 'startQuest' || e.do === 'declineQuest' || e.do === 'track') && !qmap.has(e.quest)) E(`${where}: unknown quest ${e.quest}`);
      if (e.do === 'startQuest') started.add(e.quest);
      if (['completeObjective', 'failObjective', 'deliver'].includes(e.do)) checkObjRef(e.objective, where);
      if (e.do === 'deliver') { const [q, o] = objRef(e.objective); if (qmap.get(q)?.objectives.find((x) => x.id === o)?.type !== 'deliver') E(`${where}: deliver effect on a non-deliver objective`); }
      if ((e.do === 'giveItem' || e.do === 'takeItem') && !items.has(e.item)) E(`${where}: unknown item ${e.item}`);
      if (e.do === 'addClue' && !clues.has(e.clue)) E(`${where}: unknown clue ${e.clue}`);
      if (e.do === 'rep' && !tracks.has(e.track)) E(`${where}: unknown track ${e.track}`);
      if (e.do === 'setFlag') flagsSet.add(e.flag);
      if (e.do === 'decide') { if (!decided.has(e.key)) decided.set(e.key, new Set()); decided.get(e.key).add(e.value); }
    }
  }

  for (const x of defs.externalDecisions || []) { if (!decided.has(x.key)) decided.set(x.key, new Set()); for (const v of x.values) decided.get(x.key).add(v); }   // Q3-C: made by an interface (the survey chart), not by data
  // quests
  for (const q of defs.quests) {
    const where = q.id; if (q.island !== 'merchant-citadel') E(`${where}: island must be merchant-citadel`);
    for (const k of ['title', 'summary', 'objectives']) if (!q[k]) E(`${where}: missing ${k}`);
    if (npcs && q.giver && !npcs.has(q.giver)) E(`${where}: unknown giver ${q.giver}`);
    seen(q.objectives.map((o) => o.id), where + ' objective');
    const ids = new Set(q.objectives.map((o) => o.id));
    for (const o of q.objectives) {
      const w = `${where}#${o.id}`;
      if (!OBJECTIVE_TYPES.includes(o.type)) E(`${w}: unknown objective type ${o.type}`);
      if (!o.text) E(`${w}: missing text`);
      for (const a of o.after || []) if (!ids.has(a)) E(`${w}: after unknown ${a}`);
      if (o.type === 'all') for (const a of o.of || []) if (!ids.has(a)) E(`${w}: all.of unknown ${a}`);
      if ((o.type === 'talk' || o.type === 'deliver') && npcs && !npcs.has(o.npc)) E(`${w}: unknown NPC ${o.npc}`);
      if ((o.type === 'collect' || o.type === 'deliver') && !items.has(o.item)) E(`${w}: unknown item ${o.item}`);
      if (o.type === 'discover' && !clues.has(o.clue)) E(`${w}: unknown clue ${o.clue}`);
      if (o.type === 'inspect' && !objects.has(o.target)) E(`${w}: unknown object ${o.target}`);
      if (o.type === 'visit' && !areas.has(o.area)) E(`${w}: unknown area ${o.area}`);
      if (o.type === 'measure' && !items.has(o.item)) E(`${w}: unknown sample ${o.item}`);                 // Q3-B
      if (o.type === 'condition') { if (!o.when) E(`${w}: condition objective needs when`); cond(o.when, w); collect(o.when, w); }   // Q3-C
      if (o.target?.npc && npcs && !npcs.has(o.target.npc)) E(`${w}: marker on unknown NPC`); if (o.target?.object && !objects.has(o.target.object)) E(`${w}: marker on unknown object`); if (o.target?.area && !areas.has(o.target.area)) E(`${w}: marker on unknown area`);
      effects(o.effects, w);
    }
    // ordering cycles inside a quest
    const state = new Map(); const visit = (id) => { if (state.get(id) === 1) { E(`${where}: circular 'after' at ${id}`); return; } if (state.get(id) === 2) return; state.set(id, 1); for (const a of q.objectives.find((x) => x.id === id)?.after || []) visit(a); state.set(id, 2); }; for (const o of q.objectives) visit(o.id);
    cond(q.prerequisites, where + ' prerequisites'); collect(q.prerequisites, where);
    for (const out of q.outcomes || []) { cond(out.when, `${where}:${out.id}`); collect(out.when, `${where}:${out.id}`); effects(out.effects, `${where}:${out.id}`); }
  }
  // dialogues
  for (const d of dialogues || []) {
    const where = 'dialogue ' + d.npc; if (npcs && !npcs.has(d.npc)) E(`${where}: unknown NPC`);
    if (!d.entry?.length || d.entry[d.entry.length - 1].when) E(`${where}: the last entry must be unconditional (a fallback)`);
    const reach = new Set(), stack = [];
    for (const e of d.entry || []) { cond(e.when, where + ' entry'); collect(e.when, where); if (!d.nodes[e.node]) E(`${where}: entry to missing node ${e.node}`); else stack.push(e.node); }
    while (stack.length) {
      const id = stack.pop(); if (reach.has(id)) continue; reach.add(id); const n = d.nodes[id]; if (!n) continue;
      const ch = n.choices || (n.choicesFrom ? d.nodes[n.choicesFrom]?.choices : null);
      if (n.choicesFrom && !d.nodes[n.choicesFrom]) E(`${where}.${id}: choicesFrom missing ${n.choicesFrom}`);
      if (n.goto) { if (!d.nodes[n.goto]) E(`${where}.${id}: goto missing ${n.goto}`); else stack.push(n.goto); }
      if (!ch && !n.goto && !n.end) E(`${where}.${id}: dead end (no choices, goto or end)`);
      for (const c of ch || []) { if (c.goto) { if (!d.nodes[c.goto]) E(`${where}.${id}.${c.id}: goto missing ${c.goto}`); else stack.push(c.goto); } else if (!c.end) E(`${where}.${id}.${c.id}: choice neither ends nor continues`); }
      if (ch && !ch.some((c) => !c.when)) W(`${where}.${id}: every choice is conditional (may show only disabled choices)`);
      if (Array.isArray(n.say)) { n.say.forEach((v) => { cond(v.when, `${where}.${id}`); collect(v.when, where); }); if (n.say[n.say.length - 1].when) W(`${where}.${id}: last line variant is conditional`); }
    }
    for (const id of Object.keys(d.nodes)) if (!reach.has(id)) E(`${where}: node ${id} is unreachable`);
    for (const [id, n] of Object.entries(d.nodes)) { effects(n.effects, `${where}.${id}`); for (const c of n.choices || []) { cond(c.when, `${where}.${id}.${c.id}`); collect(c.when, where); effects(c.effects, `${where}.${id}.${c.id}`); } }
  }
  // world objects
  for (const o of world?.objects || []) if (o.when) { cond(o.when, o.id + ' when'); collect(o.when, o.id); }   // Q3-C: objects that appear later
  for (const o of world?.objects || []) for (const [i, u] of (o.uses || []).entries()) { cond(u.when, `${o.id} use ${i}`); collect(u.when, o.id); effects(u.effects, `${o.id} use ${i}`); }
  for (const p of world?.npcProps || []) if (npcs && !npcs.has(p.npc)) E(`prop for unknown NPC ${p.npc}`);
  // producers for flags / decisions used in conditions; choice objectives need a deciding dialogue
  for (const [c, where] of condRefs) {
    if ('flag' in c && !flagsSet.has(c.flag) && !c.flag.startsWith('mc.flag.gone:')) E(`${where}: flag ${c.flag} is never set`);
    if ('decision' in c && !decided.has(c.decision)) E(`${where}: decision ${c.decision} is never made`);
    if ('decision' in c && 'is' in c && decided.has(c.decision) && !decided.get(c.decision).has(c.is)) E(`${where}: decision ${c.decision} never takes the value ${c.is}`);
  }
  for (const q of defs.quests) for (const o of q.objectives) if (o.type === 'choice' && !decided.has(o.key)) E(`${q.id}#${o.id}: no dialogue makes the decision ${o.key}`);
  for (const q of defs.quests) for (const out of q.outcomes || []) if (out.when?.decision && !(decided.get(out.when.decision) || new Set()).has(out.when.is)) E(`${q.id}:${out.id}: outcome can never be chosen`);
  // quests reachable: started by something, prerequisites acyclic
  for (const q of defs.quests) if (!started.has(q.id)) E(`${q.id}: nothing starts this quest`);
  const pre = (q) => { const out = []; collect(q.prerequisites, ''); const walk = (c) => { if (!c) return; if (c.all) c.all.forEach(walk); else if (c.any) c.any.forEach(walk); else if (c.quest) out.push(c.quest); }; walk(q.prerequisites); return out; };
  const st = new Map(); const visitQ = (id, path) => { if (st.get(id) === 1) { E(`circular quest prerequisites: ${[...path, id].join(' -> ')}`); return; } if (st.get(id) === 2) return; st.set(id, 1); for (const p of pre(qmap.get(id))) if (qmap.has(p)) visitQ(p, [...path, id]); st.set(id, 2); };
  for (const id of qmap.keys()) visitQ(id, []);
  for (const d of defs.deductions || []) for (const c of d.from) if (!clues.has(c)) E(`deduction ${d.id}: unknown clue ${c}`);
  return { errors, warnings, counts: { quests: qmap.size, objectives: defs.quests.reduce((s, q) => s + q.objectives.length, 0), dialogues: (dialogues || []).length, nodes: (dialogues || []).reduce((s, d) => s + Object.keys(d.nodes).length, 0), effects: effectIds.size, objects: objects.size } };
}
