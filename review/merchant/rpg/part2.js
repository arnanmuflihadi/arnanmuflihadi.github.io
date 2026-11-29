// Merchant Citadel Q3-C: merges the Part 2 storyline (data/rpg/part2.json) and the stream survey (data/rpg/survey.json) into the Part 1
// definitions. Pure: the browser (install.js) and the unit tests use the same function.
//   Always merged (so a save that holds Part 2 progress stays valid with ?q3 off): items, clues, deductions, quests, areas, gauge "samples"
//   and gauge measurement cards. Merged only with `q3on`: the dialogue (patch entries go first, so Part 2 lines win over Part 1 "after"
//   lines) and the world objects (sluice, vent stones, drying rack). With q3 off nobody offers Part 2, so it never starts.

// the survey's staff readings are measurements like the balance's: gauges act as samples, the staff as a set, the gauge cards as cards
export function withSurvey(weighing, survey) {
  return {
    ...weighing,
    sets: [...weighing.sets, { id: survey.set.id, name: survey.set.name, short: survey.set.short, factor: 1, tolerance: 0, weights: [] }],
    samples: [...weighing.samples, ...survey.gauges.map((g) => ({ id: g.id, name: g.name, shape: 'gauge', mass: 0, text: g.text, gauge: true }))],
    measurements: [...weighing.measurements, ...survey.measurements],
  };
}

export function withPart2({ defs, questFile, dialogues, world }, part2, { q3on = true } = {}) {
  const out = {
    defs: { ...defs, items: [...defs.items, ...part2.items], clues: [...defs.clues, ...part2.clues], deductions: [...(defs.deductions || []), ...part2.deductions], quests: [...defs.quests, ...part2.quests], externalDecisions: [...(defs.externalDecisions || []), ...(part2.externalDecisions || [])] },
    questFile: { ...questFile, quests: [...questFile.quests, ...part2.quests], areas: [...(questFile.areas || []), ...part2.areas] },
    dialogues, world,
  };
  if (!q3on) return out;
  const patched = dialogues.map((d) => {
    const p = part2.dialogue.patch[d.npc]; if (!p) return d;
    for (const id of Object.keys(p.nodes)) if (id in d.nodes) throw new Error(`[part2] dialogue ${d.npc}: node ${id} already exists`);
    return { ...d, entry: [...p.entry, ...d.entry], nodes: { ...d.nodes, ...p.nodes } };
  });
  for (const npc of Object.keys(part2.dialogue.patch)) if (!dialogues.some((d) => d.npc === npc)) throw new Error(`[part2] patch for ${npc}, who has no Part 1 dialogue`);
  for (const d of part2.dialogue.new) if (dialogues.some((x) => x.npc === d.npc)) throw new Error(`[part2] new dialogue for ${d.npc}, who already has one`);
  out.dialogues = [...patched, ...part2.dialogue.new];
  out.world = { ...world, objects: [...world.objects, ...part2.objects] };
  return out;
}
