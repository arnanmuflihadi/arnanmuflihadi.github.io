// Merchant Citadel P3-C: contact-aware foot locking prototype for the small quadrupeds (dog, pug, cat). Preview-side, wraps the live wildlife update
// (wildlife.js and wildlife-gait.js are not edited). Off by default: `?footik=dog` (Dog + Pug), `?footik=cat`, `?footik=all` (both) turn it on.
//   * A foot is "in contact" while its ankle is within 2 % of the body height of its lowest animated point of the current cycle. On touchdown the world
//     position is stored; during contact the hip and knee are rotated (cyclic coordinate descent, 3 passes) so the ankle stays on that point.
//     Only rotations change, so bone lengths and proportions are preserved. The lock is released when the clip lifts the foot (blended out over
//     0.12 s) or when holding it would need more than 35 % of the leg length (no overstretch).
//   * measureSlide(): ground slide of the planted feet (horizontal ankle speed in contact) against body speed, for an agent walking a straight line.
export function installFootLock(T, P, { params } = {}) {
  const W = P.wild, mode = params.get('footik'), report = { mode: mode || 'off', species: [], agents: 0, ms: 0, frames: 0, locks: 0, releasesStretch: 0 };
  if (!W) return null;
  const LEGS = [['Bone008', 'Bone009', 'Bone010'], ['Bone011', 'Bone012', 'Bone013'], ['Bone014', 'Bone015', 'Bone016'], ['Bone017', 'Bone018', 'Bone019']];
  const SPECIES = mode === 'all' ? ['Dog', 'Pug', 'Cat'] : mode === 'dog' ? ['Dog', 'Pug'] : mode === 'cat' ? ['Cat'] : [];
  const va = new T.Vector3(), vb = new T.Vector3(), vt = new T.Vector3(), ax = new T.Vector3(), Q = new T.Object3D().quaternion.constructor, q = new Q(), qp = new Q(), qw = new Q();   // the vendored build exports no Quaternion
  const legsOf = (a) => { if (a.fl) return a.fl; const by = {}; a.model.traverse((o) => { if (o.isBone) by[o.name] = o; });
    a.fl = LEGS.filter((l) => l.every((n) => by[n])).map((l) => ({ b: l.map((n) => by[n]), lock: null, w: 0, minY: Infinity, minDecay: 0, len: 0 })); return a.fl; };
  function rotateToward(bone, end, target) {                        // one CCD step: turn `bone` so that `end` points at `target` (world), as a local rotation
    bone.getWorldPosition(va); end.getWorldPosition(vb); const d1 = vb.sub(va), d2 = vt.copy(target).sub(va); if (d1.lengthSq() < 1e-10 || d2.lengthSq() < 1e-10) return;
    d1.normalize(); d2.normalize(); const c = Math.min(1, Math.max(-1, d1.dot(d2))); if (c > 0.99999) return; ax.crossVectors(d1, d2).normalize(); q.setFromAxisAngle(ax, Math.acos(c));
    bone.getWorldQuaternion(qw); bone.parent.getWorldQuaternion(qp); bone.quaternion.copy(qp.invert().multiply(q).multiply(qw)); bone.updateMatrixWorld(true); }
  function solve(a) {
    const legs = legsOf(a), h = a.spec.h || 0.5; a.model.updateMatrixWorld(true);
    for (const L of legs) { const [hip, knee, ankle] = L.b; const foot = ankle.getWorldPosition(new T.Vector3());
      if (!L.len) L.len = hip.getWorldPosition(new T.Vector3()).distanceTo(knee.getWorldPosition(new T.Vector3())) + knee.getWorldPosition(new T.Vector3()).distanceTo(foot);
      const rel = foot.y - a.pos.y; L.minY = Math.min(rel, L.minY + 0.02 * h * 0.02); const contact = rel < L.minY + 0.02 * h + 0.004;   // slowly forgetting minimum of this cycle
      if (contact && !L.lock) { L.lock = foot.clone(); report.locks++; }
      if (!contact && L.lock) L.lock = null;
      if (L.lock) { const dx = L.lock.x - foot.x, dz = L.lock.z - foot.z; if (Math.hypot(dx, dz) > 0.35 * L.len) { L.lock = null; report.releasesStretch++; } }
      L.w += ((L.lock ? 1 : 0) - L.w) * Math.min(1, (1 / 60) / 0.12 * (L.lock ? 3 : 1)); if (L.w < 0.01) continue;
      const tgt = L.lock ? new T.Vector3(foot.x + (L.lock.x - foot.x) * L.w, foot.y, foot.z + (L.lock.z - foot.z) * L.w) : foot;
      for (let it = 0; it < 3; it++) { rotateToward(knee, ankle, tgt); rotateToward(hip, ankle, tgt); } }
  }
  if (SPECIES.length) {
    report.species = SPECIES; const orig = W.update;
    W.update = function (dt, player, cam, mounted) { orig.call(this, dt, player, cam, mounted); const t0 = performance.now();
      for (const a of W.agents) { if (W.hunting && !W.hunting.alive(a)) { for (const leg of a.fl || []) { leg.lock = null; leg.w = 0; } continue; } if (!SPECIES.includes(a.sp) || !a.root.visible || a.group !== 'ground') continue; if (Math.hypot(a.pos.x - cam.x, a.pos.z - cam.z) > 30 && !W.ctl.forceFull) continue; solve(a); report.agents++; }
      report.ms += performance.now() - t0; report.frames++; };
  }
  // ---------------------------------------------------------------- measurement: straight walk, ankle slide while planted
  function measureSlide(sp, { seconds = 6, dir = 0 } = {}) {
    const a = W.agents.find((x) => x.sp === sp); if (!a) return null; W.ctl.forceFull = true;
    const x0 = a.pos.x, z0 = a.pos.z; a.yaw = dir; a.tx = x0 + Math.sin(dir) * 40; a.tz = z0 + Math.cos(dir) * 40; W.setState(a, 'WANDER', seconds + 2);
    const legs = legsOf(a), N = Math.round(seconds * 60), tr = legs.map(() => []), body = []; const v = new T.Vector3();
    for (let i = 0; i < N; i++) { P.stepSim(1 / 60); a.model.updateMatrixWorld(true); body.push([a.pos.x, a.pos.z]); legs.forEach((L, k) => { L.b[2].getWorldPosition(v); tr[k].push([v.x, v.y - a.pos.y, v.z]); }); }
    W.ctl.forceFull = false; const h = a.spec.h || 0.5; let slide = 0, cnt = 0, maxSlip = 0;
    for (const s of tr) { const lo = Math.min(...s.map((p) => p[1])); for (let i = 1; i < s.length; i++) if (s[i][1] < lo + 0.02 * h + 0.004 && s[i - 1][1] < lo + 0.02 * h + 0.004) { const d = Math.hypot(s[i][0] - s[i - 1][0], s[i][2] - s[i - 1][2]) * 60; slide += d; cnt++; maxSlip = Math.max(maxSlip, d); } }
    let bv = 0; for (let i = 1; i < body.length; i++) bv += Math.hypot(body[i][0] - body[i - 1][0], body[i][1] - body[i - 1][1]) * 60; bv /= Math.max(1, body.length - 1);
    return { species: sp, mode: report.mode, body_speed_ms: +bv.toFixed(3), planted_slide_ms: cnt ? +(slide / cnt).toFixed(3) : null, slide_ratio: cnt && bv ? +((slide / cnt) / bv).toFixed(3) : null, planted_samples: cnt, max_planted_speed_ms: +maxSlip.toFixed(3), state: a.state, clip: a.cur };
  }
  return Object.assign(report, { measureSlide, solve });
}
