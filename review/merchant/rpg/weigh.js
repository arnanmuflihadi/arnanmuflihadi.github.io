// Merchant Citadel Q3-B: equal-arm balance model (pure: no three.js, no DOM, no timers, no randomness; unit-tested in node).
// Spec: docs/planning/merchant-citadel/q3-design/03-weighing.md.
//   Each sample has a true mass (data, may change after a flag: flour that dried on the rack). Each counter weight has a label and a true
//   mass = label x its set's factor (honest coin weights 1.00, guild iron 0.98, Gondo's set 0.96).
//   Beam target angle  thetaT = clamp(K * (mL - mR) / (mL + mR + m0), +-thetaMax)   (kg, radians; positive = left pan down; K = 10 since Q3-B
//                      playtest: 40 g on 1 kg tips about 10 degrees, 10 g about 2.4, so the lean reads at the station camera)
//   Beam motion        theta'' = -k (theta - thetaT) - c theta'   stepped at a fixed 1/120 s, so the same inputs give the same swing.
//   Balanced           |mL - mR| <= the set's tolerance and the beam has been still for 0.5 s.
//   Reading            the sum of the LABELS on the right pan. A false set gives a false reading; that is the point of the mechanic.
// The engine never sees true masses: record() returns { item, set, reading } only.
export const BALANCE = { K: 10.0, m0: 0.4, thetaMax: 14 * Math.PI / 180, k: 38, c: 4.2, dt: 1 / 120, settle: 0.5, still: 0.02 };

export function weighingIndex(data) {
  const sets = new Map(data.sets.map((s) => [s.id, s]));
  const samples = new Map(data.samples.map((s) => [s.id, s]));
  return { sets, samples, stations: new Map((data.stations || []).map((s) => [s.id, s])), cards: data.measurements || [] };
}

// true mass of a sample in grams, given the save's flags
export function sampleMass(sample, flags = {}) { return sample.after && flags[sample.after.flag] ? sample.after.mass : sample.mass; }

// which measurement card (if any) a recorded reading earns
export function matchCard(cards, { item, set, reading }) {
  return cards.find((c) => c.item === item && c.match.some((m) => m.set === set && reading >= m.reading[0] && reading <= m.reading[1])) || null;
}

// one weighing session: a sample on the left pan, pieces of one set on the right pan
export function createBalance(index, { set, flags = {}, reducedMotion = false } = {}) {
  const S = index.sets.get(set); if (!S) throw new Error('[weigh] unknown set ' + set);
  const P = BALANCE;
  let left = null;                                   // sample id
  const right = new Set();                           // indices into S.weights (each piece once)
  let theta = 0, omega = 0, stillFor = 0, acc = 0;

  const leftMass = () => (left ? sampleMass(index.samples.get(left), flags) : 0);
  const rightMass = () => [...right].reduce((a, i) => a + S.weights[i] * S.factor, 0);
  const rightLabel = () => [...right].reduce((a, i) => a + S.weights[i], 0);
  function target() { const mL = leftMass() / 1000, mR = rightMass() / 1000; const t = P.K * (mL - mR) / (mL + mR + P.m0); return Math.max(-P.thetaMax, Math.min(P.thetaMax, t)); }
  function kick() { stillFor = 0; }
  function step1() {
    const tt = target();
    if (reducedMotion) { theta += (tt - theta) * Math.min(1, P.dt / 0.08); omega = 0; }        // no swing: eases to the target in about 0.3 s
    else { omega += (-P.k * (theta - tt) - P.c * omega) * P.dt; theta += omega * P.dt; }
    const still = Math.abs(omega) < P.still && Math.abs(theta - tt) < 0.004;
    stillFor = still ? stillFor + P.dt : 0;
  }
  const api = {
    set: S,
    get left() { return left; },
    get right() { return [...right].sort((a, b) => a - b); },
    get theta() { return theta; },
    get omega() { return omega; },
    setLeft(id) { if (id != null && !index.samples.has(id)) throw new Error('[weigh] unknown sample ' + id); left = id; kick(); },
    add(i) { if (!Number.isInteger(i) || i < 0 || i >= S.weights.length || right.has(i)) return false; right.add(i); kick(); return true; },
    remove(i) { if (!right.delete(i)) return false; kick(); return true; },
    clear() { right.clear(); kick(); },
    // advance real time; fixed internal steps keep the motion deterministic for any frame rate
    step(seconds) { acc += Math.min(seconds, 0.25); while (acc >= P.dt) { step1(); acc -= P.dt; } return api.status(); },
    settleNow(maxSeconds = 6) { for (let t = 0; t < maxSeconds && !api.status().balanced && !(stillFor >= P.settle); t += P.dt) step1(); return api.status(); },
    status() {
      const d = leftMass() - rightMass(), within = left != null && right.size > 0 && Math.abs(d) <= S.tolerance;
      return {
        heavier: Math.abs(d) <= S.tolerance ? 'even' : d > 0 ? 'left' : 'right',
        gap: gapWords(Math.abs(d), S.tolerance),             // assist text: what the beam shows, never the exact true mass
        settled: stillFor >= P.settle, balanced: within && stillFor >= P.settle,
        reading: rightLabel(), theta, target: target(),
      };
    },
    record() { const s = api.status(); if (!s.balanced) return null; return { item: left, set: S.id, reading: s.reading }; },
  };
  return api;
}

export function gapWords(g, tol) {
  if (g <= tol) return 'level';
  if (g < 15) return 'a hair';
  if (g > 300) return 'a lot';
  return 'about ' + Math.round(g / 10) * 10 + ' g';
}
