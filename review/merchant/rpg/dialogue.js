// Merchant Citadel Q2: branching dialogue runner (pure; reads quest state through the engine's condition language, changes it only through effects).
// A dialogue file per important NPC (data/rpg/dialogue.json):
//   { npc, speaker, role, entry: [{ when, node }], nodes: { id: { say, speaker?, emote?, effects?, choices?, choicesFrom?, goto?, end? } } }
//   say: a string, or [{ when?, text }] (the first variant whose condition holds: evidence- and reputation-dependent lines)
//   choice: { id, text, tag?, when?, showDisabled?, reason?, effects?, goto?, end? } (hidden when `when` fails, or shown disabled with the reason)
// Entering a node marks it seen ('npc.node') and emits a talk event (talk objectives may name the node). Effects run when a choice is taken
// (or when a node is entered, for node effects). Leaving at any moment (Esc, walking away) is safe: effects are atomic per choice and the next
// conversation starts again from the entry list, which reflects the progress already made (re-entry, interrupted conversations).
export function createDialogue(engine, files) {
  const byNpc = new Map(files.map((d) => [d.npc, d]));
  let cur = null;                                                                       // { d, nodeId }

  const pick = (say) => { if (typeof say === 'string') return say; for (const v of say || []) if (!v.when || engine.cond(v.when)) return v.text; return '…'; };
  function choicesOf(d, node) {
    const src = node.choices || (node.choicesFrom ? d.nodes[node.choicesFrom].choices : null);
    if (!src) return node.goto ? [{ id: '__next', text: 'Continue', enabled: true }] : [{ id: '__end', text: 'Leave', enabled: true, exit: true }];
    const out = [];
    for (const c of src) { const ok = !c.when || engine.cond(c.when); if (!ok && !c.showDisabled) continue; out.push({ id: c.id, text: c.text, tag: c.tag || null, enabled: ok, reason: ok ? null : (c.reason || 'Not available yet.'), exit: !!c.end && !c.goto }); }
    return out;
  }
  function view() {
    if (!cur) return null; const { d, nodeId } = cur, node = d.nodes[nodeId];
    return { npc: d.npc, speaker: node.speaker || d.speaker, role: node.speaker ? '' : d.role, node: nodeId, text: pick(node.say), emote: node.emote || null, choices: choicesOf(d, node) };
  }
  function enter(d, nodeId) {
    if (!d.nodes[nodeId]) throw new Error(`[rpg] dialogue ${d.npc}: missing node ${nodeId}`);
    cur = { d, nodeId }; const node = d.nodes[nodeId];
    if (node.effects) engine.apply(node.effects, `${d.npc}.${nodeId}`);
    engine.emit('talk', { npc: d.npc, node: nodeId });
    return view();
  }
  return {
    has: (npc) => byNpc.has(npc),
    file: (npc) => byNpc.get(npc),
    get active() { return cur ? { npc: cur.d.npc, node: cur.nodeId } : null; },
    open(npc) { const d = byNpc.get(npc); if (!d) return null; const e = d.entry.find((x) => !x.when || engine.cond(x.when)); if (!e) return null; return enter(d, e.node); },
    view,
    choose(id) {
      if (!cur) return null; const { d, nodeId } = cur, node = d.nodes[nodeId];
      if (id === '__end') { cur = null; return null; }
      if (id === '__next') return enter(d, node.goto);
      const src = node.choices || (node.choicesFrom ? d.nodes[node.choicesFrom].choices : []);
      const c = src.find((x) => x.id === id); if (!c) return view();
      if (c.when && !engine.cond(c.when)) return view();                                   // disabled choice: nothing happens
      engine.markSeen(`${d.npc}.${nodeId}.${c.id}`);
      if (c.effects) engine.apply(c.effects, `${d.npc}.${nodeId}.${c.id}`);
      if (c.goto) return enter(d, c.goto);
      cur = null; return null;                                                              // end
    },
    close() { cur = null; },
  };
}
