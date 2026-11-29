// Merchant Citadel Q3-C: stream survey rules (pure; the gauge view in rpg/survey.js and the unit tests share them).
// Spec: docs/planning/merchant-citadel/q3-design/05-survey.md.
//   A staff reading is a measurement like a weighing: weigh { item: gauge, set: the staff, reading: cm }. Inside the gauge's tolerance it
//   matches the gauge's card; outside it is kept as a plain reading and the player can read again.
//   Marking a stretch on the chart is a decision that may be overwritten. The right stretch (between the two stones whose readings differ)
//   also records the clue "the water drops between G2 and G3"; a wrong one returns Dewi's reason. Both ends must have card readings first.

export const SURVEY_STATION = 'mc.survey';

export function recordReading(engine, survey, gaugeId, cm) {
  if (!survey.gauges.some((g) => g.id === gaugeId)) throw new Error('[survey] unknown gauge ' + gaugeId);
  engine.emit('weigh', { station: SURVEY_STATION, item: gaugeId, set: survey.set.id, reading: Math.round(cm) });
  return engine.state.measurements.find((m) => m.item === gaugeId && m.reading === Math.round(cm)) || null;
}

// the chart's points: per gauge, the reading that matched its card (else the latest plain reading, else none)
export function profile(engine, survey) {
  const ms = engine.state.measurements;
  return survey.gauges.map((g) => {
    const mine = ms.filter((m) => m.item === g.id);
    const good = mine.find((m) => m.card), last = mine[mine.length - 1];
    return { id: g.id, short: g.short, name: g.name, reading: good ? good.reading : last ? last.reading : null, card: !!good };
  });
}

export function markable(engine, survey, segId) {
  const s = survey.segments.find((x) => x.id === segId); if (!s) return false;
  const p = profile(engine, survey), a = p.find((x) => x.id === s.from), b = p.find((x) => x.id === s.to);
  return !!(a?.card && b?.card);
}

export function markSegment(engine, survey, segId) {
  const s = survey.segments.find((x) => x.id === segId); if (!s) throw new Error('[survey] unknown stretch ' + segId);
  if (!markable(engine, survey, segId)) return { ok: false, text: `Read ${s.label.replace(' to ', ' and ')} first: the chart needs both readings.` };
  engine.apply([{ do: 'decide', key: survey.decision, value: segId, overwrite: true }], 'survey');
  if (segId === survey.answer) { engine.apply([{ id: 'mc.survey:water-drop', do: 'addClue', clue: 'mc.clue.water-drop' }], 'survey'); return { ok: true, text: 'Dewi: "There. Between G2 and G3 the stream loses a hand of water. Search that bank."' }; }
  return { ok: false, text: survey.wrong[segId] || 'Dewi: "The readings either side of that stretch agree. Nothing is lost there."' };
}
