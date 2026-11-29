// The native Q3-C codec owns the quest data. The world envelope owns its commit.
const kind = new Set(['quest:started', 'objective:done', 'quest:completed']);
export const milestoneEvent = 'atlas:quest-milestone';

export function milestone(event, regionId) {
  if (!kind.has(event.type) || typeof event.quest !== 'string' ||
      (event.type === 'objective:done' && typeof event.objective !== 'string')) return null;
  const objectiveId = event.type === 'objective:done' ? event.objective : null;
  return Object.freeze({
    version: 1, regionId, questId: event.quest, type: event.type, objectiveId,
    id: JSON.stringify([regionId, event.quest, event.type, objectiveId]),
  });
}

export function createQuestSession(raw, write, publish) {
  const nativeKey = 'arnan:atlas:merchant-citadel:save';
  const entries = new Map();
  if (typeof raw === 'string') entries.set(nativeKey, raw);
  const settings = new Map();
  const storage = (values) => ({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  });
  const emitted = new Set();
  return {
    storage: storage(entries), settings: storage(settings),
    get snapshot() { return entries.get(nativeKey) ?? null; },
    commit(events) {
      if (!write()) return false;
      for (const event of events) {
        const envelope = milestone(event, 'merchant-citadel');
        if (!envelope || emitted.has(envelope.id)) continue;
        emitted.add(envelope.id);
        publish(envelope);
      }
      return true;
    },
  };
}
