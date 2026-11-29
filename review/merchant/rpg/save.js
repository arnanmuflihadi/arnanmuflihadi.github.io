// Merchant Citadel Q2: versioned local save (localStorage in the browser, any {getItem, setItem, removeItem} store in tests).
// Payload: { schema: 'arnan-atlas-save', version, island, savedAt, state (engine snapshot), player: { x, n, yaw } | null }
// Only game progress is stored: no names, no accounts, no personal data. Loading validates every field; a payload that is corrupt or from an
// unknown newer version is moved aside under '<key>:corrupt:<time>' (never deleted) and the game starts clean with a notice.
export const SAVE_SCHEMA = 'arnan-atlas-save';
// Q3-C: readings may be negative (gauge stones read in cm below the founding line).
// Version 2 (Q3-B): adds measurements, theories, revised and board to the state. A version 1 save is migrated on load (nothing in it changes;
// the new fields start empty) and a copy of the raw version 1 text is kept under '<key>:v1:<time>' first, so going back to the Q2 build
// can restore it by hand. A version 2 save opened by the Q2 build is quarantined there as newer (kept, never deleted).
export const SAVE_VERSION = 2;
export const MIGRATIONS = {
  1: (p) => ({ ...p, version: 2, state: isObj(p.state) ? { ...p.state, measurements: [], theories: {}, revised: [], board: { attempts: {} } } : p.state }),
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);
const strArr = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string');

export function validateSave(p, engineDefs) {
  const err = [];
  if (!isObj(p)) return ['payload is not an object'];
  if (p.schema !== SAVE_SCHEMA) err.push('schema');
  if (!isInt(p.version) || p.version < 1) err.push('version');
  if (p.version > SAVE_VERSION) err.push(`version ${p.version} is newer than this game (${SAVE_VERSION})`);
  if (p.island !== 'merchant-citadel') err.push('island');
  const s = p.state; if (!isObj(s)) return [...err, 'state'];
  const qids = new Set(engineDefs.quests.map((q) => q.id)), itemIds = new Set(engineDefs.items.map((i) => i.id)), clueIds = new Set([...engineDefs.clues.map((c) => c.id), ...(engineDefs.deductions || []).map((d) => d.id)]);
  if (!isObj(s.quests)) err.push('quests'); else for (const [id, r] of Object.entries(s.quests)) {
    if (!qids.has(id)) continue;                                                           // unknown quest ids are kept but inert (forward compatibility)
    if (!isObj(r) || !['active', 'declined', 'completed', 'failed'].includes(r.state)) { err.push('quest ' + id); continue; }
    if (!isObj(r.objectives) || !Object.values(r.objectives).every((v) => ['locked', 'active', 'done', 'failed'].includes(v))) err.push('objectives ' + id);
    const q = engineDefs.quests.find((x) => x.id === id); if (r.state === 'active' && Object.keys(r.objectives).some((o) => !q.objectives.some((d) => d.id === o))) err.push('unknown objective in ' + id);
    if (r.failures != null && (!isObj(r.failures) || !Object.values(r.failures).every((n) => isInt(n) && n >= 0))) err.push('failures ' + id);
  }
  if (!isObj(s.items) || !Object.entries(s.items).every(([k, n]) => itemIds.has(k) && isInt(n) && n > 0 && n < 1000)) err.push('items');
  if (!strArr(s.clues) || !s.clues.every((c) => clueIds.has(c))) err.push('clues');
  if (!isObj(s.flags)) err.push('flags');
  if (!isObj(s.decisions) || !Object.values(s.decisions).every((v) => typeof v === 'string')) err.push('decisions');
  if (!isObj(s.rep) || !Object.values(s.rep).every((v) => isInt(v) && v >= -5 && v <= 5)) err.push('rep');
  if (!isInt(s.coins) || s.coins < 0 || s.coins > 1e6) err.push('coins');
  for (const k of ['applied', 'seen', 'inspected']) if (!strArr(s[k])) err.push(k);
  if (s.tracked != null && typeof s.tracked !== 'string') err.push('tracked');
  if (p.version >= 2) {
    const theoryIds = new Set((engineDefs.theories || []).map((t) => t.id));
    if (!Array.isArray(s.measurements) || s.measurements.length > 500 || !s.measurements.every((m) => isObj(m) && typeof m.item === 'string' && typeof m.set === 'string' && isInt(m.reading) && m.reading >= -1000 && m.reading <= 100000 && typeof m.station === 'string' && (m.card === null || typeof m.card === 'string') && isInt(m.seq))) err.push('measurements');
    if (!isObj(s.theories) || !Object.entries(s.theories).every(([k, t]) => theoryIds.has(k) && isObj(t) && isInt(t.seq) && strArr(t.from))) err.push('theories');
    if (!Array.isArray(s.revised) || !s.revised.every((r) => isObj(r) && typeof r.id === 'string' && typeof r.by === 'string' && isInt(r.seq))) err.push('revised');
    if (!isObj(s.board) || !isObj(s.board.attempts) || !Object.values(s.board.attempts).every((n) => isInt(n) && n >= 0)) err.push('board');
  }
  if (p.player != null && !(isObj(p.player) && ['x', 'n', 'yaw'].every((k) => Number.isFinite(p.player[k])))) err.push('player');
  return err;
}

export function createSaveStore(storage, { key = 'arnan:atlas:merchant-citadel:save', defs, now = () => new Date().toISOString() } = {}) {
  const status = { lastSaved: null, lastError: null, quarantined: [], loadedFrom: null };
  function quarantine(raw, why) { const k = `${key}:corrupt:${Date.now()}`; try { storage.setItem(k, raw); storage.removeItem(key); status.quarantined.push({ key: k, why }); } catch (e) { status.lastError = String(e); } return k; }
  return {
    status, key,
    load() {
      let raw = null; try { raw = storage.getItem(key); } catch (e) { status.lastError = String(e); return { ok: false, reason: 'storage unavailable' }; }
      if (raw == null) return { ok: false, reason: 'none' };
      let p; try { p = JSON.parse(raw); } catch (e) { return { ok: false, reason: 'corrupt', quarantined: quarantine(raw, 'not JSON') }; }
      const from = p && p.version;
      try { while (p && isInt(p.version) && p.version < SAVE_VERSION && MIGRATIONS[p.version]) p = MIGRATIONS[p.version](p); } catch (e) { return { ok: false, reason: 'corrupt', errors: ['migration: ' + e], quarantined: quarantine(raw, 'migration failed') }; }
      const err = validateSave(p, defs);
      if (err.length) return { ok: false, reason: p && p.version > SAVE_VERSION ? 'incompatible' : 'corrupt', errors: err, quarantined: quarantine(raw, err.join('; ')) };
      if (isInt(from) && from < SAVE_VERSION) { const k = `${key}:v${from}:${Date.now()}`; try { storage.setItem(k, raw); status.migratedFrom = { version: from, backup: k }; } catch (e) { status.lastError = String(e); } }
      status.loadedFrom = p.savedAt; return { ok: true, payload: p, migratedFrom: isInt(from) && from < SAVE_VERSION ? from : null };
    },
    save(state, player) {
      const p = { schema: SAVE_SCHEMA, version: SAVE_VERSION, island: 'merchant-citadel', savedAt: now(), state, player: player || null };
      try { storage.setItem(key, JSON.stringify(p)); status.lastSaved = p.savedAt; status.lastError = null; return true; } catch (e) { status.lastError = String(e); return false; }
    },
    clear() { try { storage.removeItem(key); } catch (e) { /* ignore */ } },
    raw() { try { return storage.getItem(key); } catch (e) { return null; } },
  };
}
