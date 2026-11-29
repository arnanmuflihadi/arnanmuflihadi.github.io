// Merchant Citadel P3-B batch 5 (WP-B): wildlife locomotion corrections, installed on the live wildlife instance. wildlife.js itself is not edited
// (it also carries the separately owned dragon-hunting hooks). `?gait=0` leaves the batch 4 behaviour untouched.
//
// Measured causes (doc 03 of batch 5):
//   1. Playback-rate mismatch, not missing stride: the farm clips (sheep, lamb, cow, horse, pig, llama, pug) DO sweep their feet backward during stance
//      (stance fraction 0.77), but at clip rate 1 only at 0.08-0.33 m/s. The speed table assumed one rate-1 cycle covers 0.7-1.4 m/s, so the clip played
//      3-5x too slowly and planted hooves slid forward at about 70-80 % of body speed. Fix: the ground speed per rate-1 cycle (cs / csr) is MEASURED from each
//      species' own foot bones at load time; where the short clip stride would need more than the existing 2.8x rate clamp, the walk speed is lowered instead.
//   2. The dog, cat and chick rigs are authored facing +-X while the behaviour moves along local +Z, so they walked sideways (crab-walk, pre-existing since batch 2).
//      Fix: the model is turned inside its root so the head leads (direction found from the rig's own bones).
//   3. Behaviour variety: grazing animals now shuffle a short step forward now and then instead of standing frozen for the whole graze, and resume grazing.
export function installGait(T, W, { params, heightAt } = {}) {
  const off = params && params.get('gait') === '0'; const report = { off, species: {}, rotated: [], shuffles: 0 };
  if (!W) return report;
  const RATE_MAX = 2.75;                                                    // wildlife.js clamps the clip rate to 2.8; stay just under it
  const v = new T.Vector3();
  // ---------------------------------------------------------------------------------------------- 1. measure the stance sweep of each ground species
  function sweep(P, clip, spec) {
    const model = T.cloneSkeleton(P.gltf.scene); model.scale.setScalar(P.k); model.updateMatrixWorld(true);
    const mixer = new T.AnimationMixer(model); mixer.clipAction(clip).play(); const bones = []; model.traverse((o) => { if (o.isBone) bones.push(o); });
    const N = 48, D = clip.duration, tr = new Map(); for (let i = 0; i < N; i++) { mixer.setTime(D * i / N); model.updateMatrixWorld(true); for (const b of bones) { b.getWorldPosition(v); (tr.get(b) || tr.set(b, []).get(b)).push([v.x, v.y, v.z]); } }
    mixer.stopAllAction(); mixer.uncacheRoot(model);
    // body axis: the horizontal axis along which the lowest bones swing most
    const lows = [...tr.entries()].map(([b, a]) => ({ b, a, ymin: Math.min(...a.map((p) => p[1])), xr: Math.max(...a.map((p) => p[0])) - Math.min(...a.map((p) => p[0])), zr: Math.max(...a.map((p) => p[2])) - Math.min(...a.map((p) => p[2])) }));
    const lo = Math.min(...lows.map((s) => s.ymin)); const feet = lows.filter((s) => s.ymin < lo + 0.05 * spec.h && /foot|ik|bone0(05|06|08|09)|bone01[0369]/i.test(s.b.name) || s.ymin < lo + 0.012).filter((s) => Math.max(s.xr, s.zr) > 0.004);
    const axis = feet.reduce((q, s) => q + s.xr, 0) > feet.reduce((q, s) => q + s.zr, 0) ? 0 : 2;
    // stance = frames within 2 % of the standing height above that foot's lowest point, swing = the rest. The forward sign comes from the swing phase
    // (a foot is carried forward while lifted), and the stance sweep is the backward speed of the planted foot along the body axis.
    const per = feet.map((s) => { const th = s.ymin + Math.max(0.006, 0.02 * spec.h); const st = s.a.map((p) => p[1] < th); let dSt = 0, cSt = 0, dSw = 0;
      for (let i = 0; i < N; i++) { const j = (i + 1) % N, d = s.a[j][axis] - s.a[i][axis]; if (st[i] && st[j]) { dSt += d; cSt++; } else dSw += d; }
      return { name: s.b.name, beta: st.filter(Boolean).length / N, vSt: cSt ? dSt / cSt * N / D : 0, sw: dSw }; }).filter((q) => q.beta > 0.1 && q.beta < 0.95);
    const sws = per.map((q) => q.sw).sort((a, b) => a - b), fwd = sws.length && sws[sws.length >> 1] < 0 ? -1 : 1;
    const vs = per.map((q) => -q.vSt * fwd).filter((x) => x > 0.01).sort((a, b) => a - b); const vSt = vs.length ? vs[vs.length >> 1] : 0;
    // phase table: mean backward speed of the feet planted at each of the N phases (rate 1); used to let the body travel with its planted feet
    const ph = new Float32Array(N); const used = feet.filter((s) => per.some((q) => q.name === s.b.name));
    for (let i = 0; i < N; i++) { let sum = 0, c = 0; const j = (i + 1) % N; for (const s of used) { const th = s.ymin + Math.max(0.006, 0.02 * spec.h); if (s.a[i][1] < th && s.a[j][1] < th) { sum += -(s.a[j][axis] - s.a[i][axis]) * fwd * N / D; c++; } } ph[i] = c ? sum / c : NaN; }
    for (let i = 0; i < N; i++) if (Number.isNaN(ph[i])) { let k = 1; while (k < N && Number.isNaN(ph[(i + k) % N]) && Number.isNaN(ph[(i - k + N) % N])) k++; const q = ph[(i + k) % N], r = ph[(i - k + N) % N]; ph[i] = Number.isNaN(q) ? r : Number.isNaN(r) ? q : (q + r) / 2; }
    let m = 0; for (let i = 0; i < N; i++) m += ph[i]; m /= N; for (let i = 0; i < N; i++) ph[i] = m > 0.01 ? Math.max(0.4, Math.min(1.8, ph[i] / m)) : 1;
    return { phase: ph, axis: axis === 0 ? 'x' : 'z', fwd, vSt, beta: per.length ? per.reduce((q, p) => q + p.beta, 0) / per.length : 0, feet: per.map((q) => q.name) };
  }
  // ---------------------------------------------------------------------------------------------- 0. clips with a frozen tail: every farm Walk clip holds its last pose for the
  // second half of its length (sheep 2.667 s -> motion ends at 1.333 s, cow 3.333 -> 1.667), so a looping walk froze the legs for half of every cycle while the body moved on.
  // The clip is cut to the time of its last real key change (the pose there equals the first frame, so the cut loops seamlessly).
  report.trimmed = {};
  if (!off) for (const [sp, P] of Object.entries(W.protos)) for (const [name, c] of Object.entries(P.clips || {})) {
    if (c.userData && c.userData.b5trim) continue; let tEnd = 0;
    for (const tr of c.tracks) { const n = tr.times.length, k = tr.getValueSize(), V = tr.values; for (let i = n - 2; i >= 0; i--) { let d = 0; for (let j = 0; j < k; j++) d = Math.max(d, Math.abs(V[i * k + j] - V[(n - 1) * k + j])); if (d > 1e-4) { tEnd = Math.max(tEnd, tr.times[i + 1]); break; } } }
    if (tEnd > 0.2 && tEnd < c.duration * 0.9) { report.trimmed[sp + ':' + name] = [+c.duration.toFixed(3), +tEnd.toFixed(3)]; c.duration = tEnd; c.userData = { ...(c.userData || {}), b5trim: 1 }; }
  }
  function reverseClip(c) { const D = c.duration; for (const tr of c.tracks) { const n = tr.times.length, k = tr.getValueSize(), t = Float32Array.from(tr.times), V = Float32Array.from(tr.values);
      for (let i = 0; i < n; i++) { tr.times[i] = D - t[n - 1 - i]; for (let j = 0; j < k; j++) tr.values[i * k + j] = V[(n - 1 - i) * k + j]; } } c.userData = { ...(c.userData || {}), b5rev: 1 }; }
  for (const [sp, P] of Object.entries(W.protos)) {
    const spec = W.SPECIES[sp]; if (!spec || spec.kind !== 'ground') continue; const was = { walk: spec.walk, flee: spec.flee, cs: spec.cs, csr: spec.csr };
    let w = P.alias.walk ? sweep(P, P.alias.walk, spec) : null; const r = P.alias.run ? sweep(P, P.alias.run, spec) : null;
    // a rig that faces +Z but whose walk clip carries the lifted feet backwards plays its cycle in reverse (red fox trot): reverse the keys once
    if (!off && w && w.axis === 'z' && w.fwd < 0 && !(P.alias.walk.userData && P.alias.walk.userData.b5rev)) { reverseClip(P.alias.walk); report.reversed = [...(report.reversed || []), sp]; w = sweep(P, P.alias.walk, spec); }
    const rec = { was, walkClip: w ? { ...w, phase: undefined } : null, runClip: r ? { ...r, phase: undefined } : null }; if (w && !off) P.walkPhase = w.phase;
    if (w && w.axis === 'x') { rec.sideways = true; if (!off) P.yawFix = w.fwd > 0 ? -Math.PI / 2 : Math.PI / 2; }
    if (off) { report.species[sp] = rec; continue; }                       // ?gait=0: measure only (the QA helpers use the same foot bones), change nothing
    if (w && w.vSt > 0.02) {                                               // the sweep is measured along the body axis, so turned rigs qualify too
      spec.cs = w.vSt; if (spec.walk > RATE_MAX * spec.cs) spec.walk = +(RATE_MAX * spec.cs).toFixed(3);
      if (r && r.vSt > 0.05) { spec.csr = r.vSt; if (spec.flee > RATE_MAX * spec.csr) spec.flee = +(RATE_MAX * spec.csr).toFixed(3); }
      rec.fixed = true;
    } else rec.fixed = false;                                               // feet barely sweep (dog, cat, chick) or sweep sideways: no rate can plant them; speed table kept
    rec.now = { walk: spec.walk, flee: spec.flee, cs: +(+spec.cs).toFixed(3), csr: spec.csr ? +(+spec.csr).toFixed(3) : null }; report.species[sp] = rec;
  }
  if (off) { W.gaitReport = report; return report; }
  // ---------------------------------------------------------------------------------------------- 2. sideways rigs: turn the model inside its root so the head leads
  for (const a of W.agents) { const f = W.protos[a.sp] && W.protos[a.sp].yawFix; if (f && a.model) { a.model.rotation.y = f; report.rotated.push(a.sp); } }
  report.rotated = [...new Set(report.rotated)];
  // ---------------------------------------------------------------------------------------------- 3. graze shuffle: a short step forward during long grazes, then back to grazing
  let sd = 91; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const orig = W.update;
  W.update = function (dt, player, cam, mounted) {
    orig.call(this, dt, player, cam, mounted);
    // distant moving animals (70-130 m: the original update moves them but never advances their animation) get their clip advanced every 8th frame,
    // so a walking sheep far away steps at 7.5 Hz instead of gliding in a frozen mid-stride pose; idle and grazing animals stay untouched
    const now = performance.now(), fr = (W.b5frame = (W.b5frame || 0) + 1);
    for (const a of W.agents) {
      if ((W.hunting && !W.hunting.alive(a)) || !a.root.visible || W.ctl.forceFull) { a.b5mt = now; continue; } const cd = Math.hypot(a.pos.x - cam.x, a.pos.z - cam.z, a.pos.y - cam.y);
      if (cd < 70 || cd > 130) { a.b5mt = now; continue; } const moving = a.group !== 'ground' || (a.vel || 0) > 0.07; if (!moving) { a.b5mt = now; continue; }
      if ((fr + (a.phase * 7 | 0)) % 8 === 0) { a.mixer.update(Math.min(0.25, (now - (a.b5mt ?? now)) / 1000)); a.b5mt = now; report.farAnim = (report.farAnim || 0) + 1; }
    }
    for (const a of W.agents) {                                             // the body travels with its planted feet: speed follows the clip phase (mean unchanged)
      if ((W.hunting && !W.hunting.alive(a)) || a.group !== 'ground' || a.cur !== 'walk' || !(a.vel > 0.07) || a.vel > a.spec.walk * 1.2 || a.state === 'FLEE' || !a.root.visible) continue; const tab = W.protos[a.sp].walkPhase; if (!tab) continue;   // walking only: a flee on the walk clip (rigs without a run clip) keeps its constant speed
      if (Math.hypot(a.pos.x - cam.x, a.pos.z - cam.z, a.pos.y - cam.y) >= 32 && !W.ctl.forceFull) continue;   // full-rate agents only (the original update throttles farther ones)
      const act = a.act.walk, f = (act.time / act.getClip().duration) * tab.length, i0 = Math.floor(f) % tab.length, i1 = (i0 + 1) % tab.length, k = tab[i0] + (tab[i1] - tab[i0]) * (f - Math.floor(f));
      const ds = (k - 1) * a.vel * dt, x = a.pos.x + Math.sin(a.yaw) * ds, z = a.pos.z + Math.cos(a.yaw) * ds;
      if (W.groundOk(x, z, a.pos.y)) { a.pos.x = x; a.pos.z = z; a.pos.y = heightAt(x, z); }
    }
    for (const a of W.agents) {
      if (a.group !== 'ground' || !a.spec.graze) continue;
      if (a.state === 'GRAZE') {
        a.b5g = (a.b5g ?? (4 + 5 * rnd())) - dt;
        if (a.b5g <= 0 && a.timer > 2.5) { a.b5g = 5 + 6 * rnd(); const d = 0.7 + 0.8 * rnd(), yaw = a.yaw + (rnd() - 0.5) * 0.9, x = a.pos.x + Math.sin(yaw) * d, z = a.pos.z + Math.cos(yaw) * d;
          if (W.groundOk(x, z)) { a.b5resume = a.timer; a.tx = x; a.tz = z; W.setState(a, 'WANDER', 6); report.shuffles++; } }
      } else if (a.b5resume !== undefined) {
        if (a.state === 'IDLE') { W.setState(a, 'GRAZE', a.b5resume); delete a.b5resume; }
        else if (a.state !== 'WANDER') delete a.b5resume;                    // disturbed (alert / flee): the normal reaction wins
      }
    }
  };
  W.gaitReport = report; return report;
}
