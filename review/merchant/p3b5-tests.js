// Merchant Citadel P3-B batch 5: reproducible QA helpers (real browser, scripted). Results are returned and, with a tag, POSTed to evidence/ (server.mjs, new names only).
export function installB5Tests(P) {
  const I = P.island, T = P.T, DT = 1 / 60, W = P.wild;
  const save = async (name, data) => { await fetch('/__save?name=' + encodeURIComponent(name), { method: 'POST', body: JSON.stringify(data, null, 1) }); };
  const r3 = (v) => Math.round(v * 1000) / 1000, H = (x, n) => P.heightAt(x, -n), PITCH0 = P.input.pitch;   // follow-camera benchmarks depend on the camera pitch left by earlier tests: pin it
  // ten benchmark cameras: the eight batch 4 cameras unchanged + a low aerial (no dragon: a free camera) + a distant island profile
  const CAMS = () => ({ ...P.b4.CAMS(),
    'low aerial': () => I.setCam([120, 10, 28], [30, 60, -4], 55), 'distant profile': () => I.setCam([430, 40, -10], [5, 40, -24], 30) });
  async function matrix(tag = '', names = null, opts = {}) {
    const cams = CAMS(), out = { when: new Date().toISOString(), url: location.search, tag, dpr: devicePixelRatio, size: [innerWidth, innerHeight], shadows: P.renderer.shadowMap.enabled, cases: {} };
    for (const [k, f] of Object.entries(cams)) { if (names && !names.includes(k)) continue;
      P.input.pitch = PITCH0; const wl = W ? W.stats : null, w0 = wl ? { ms: wl.ms, frames: wl.frames } : null;
      const m = await I.measure(k, f, { frames: opts.frames || 150, warm: opts.warm || 30 }); const fs = P.isl.flora ? P.isl.flora.stats : null, mem = P.renderer.info.memory;
      out.cases[k] = { p50: m.frame_complete_ms.p50, p95: m.frame_complete_ms.p95, max: m.frame_complete_ms.max, cpu_p50: m.cpu_submit_ms.p50, calls: m.calls, triangles: m.triangles,
        flora_drawn: fs && fs.drawn, flora_culled: fs && fs.culled, flora_ms_per_update: fs && fs.updates ? r3(fs.ms / fs.updates) : null,
        wild_ms_per_update: wl && wl.frames > w0.frames ? r3((wl.ms - w0.ms) / (wl.frames - w0.frames)) : null, wild_visible: wl && wl.visible, wild_mixers: wl && wl.mixers,
        textures: mem.textures, geometries: mem.geometries, cloudfall_tris: P.isl.cloudfall ? P.isl.cloudfall.triangles() : 0, town_detail_hidden: P.townLod ? P.townLod.hidden : null };
      await P.b4.sleep(); }
    if (tag) await save('p3b5-matrix-' + tag + '.json', out); return out;
  }
  // in-game foot slide: one agent walks a straight, free line at full update rate; stance = foot within 2 % of the standing height of its lowest point over the run;
  // slide = horizontal world foot speed during stance, as a fraction of the body speed (0 = planted, 1 = the foot moves with the body). Stance = foot within 2 % of
  // the standing height above its lowest point, measured in the animal's own frame
  function footSlide(sp, { seconds = 8, heading = null } = {}) {
    const a = W.agents.find((q) => q.sp === sp && q.group === 'ground'); if (!a) return null;
    const rec = P.gait && P.gait.species && P.gait.species[sp], names = rec && rec.walkClip ? rec.walkClip.feet : null; const feet = []; a.model.traverse((o) => { if (o.isBone && (names ? names.includes(o.name) : /Foot/.test(o.name))) feet.push(o); });
    if (!feet.length) return { sp, error: 'no foot bones' };
    W.ctl.forceFull = true; const far = { x: 9999, z: 9999, y: 0 }, cam = { x: a.pos.x, y: a.pos.y + 3, z: a.pos.z };
    // pick the longest free straight line from the agent's home
    let best = null; for (let k = 0; k < 24; k++) { const yaw = heading ?? k * Math.PI / 12; let d = 0; for (let s = 0.5; s <= 14; s += 0.5) { if (!W.groundOk(a.home.x + Math.sin(yaw) * s, a.home.z + Math.cos(yaw) * s)) break; d = s; } if (!best || d > best.d) best = { yaw, d }; if (heading !== null) break; }
    a.pos.set(a.home.x, P.heightAt(a.home.x, a.home.z), a.home.z); a.yaw = best.yaw; a.vel = 0; a.stuck = 0; W.setState(a, 'WANDER', 30); a.tx = a.home.x + Math.sin(best.yaw) * best.d; a.tz = a.home.z + Math.cos(best.yaw) * best.d;
    const v = new T.Vector3(), track = feet.map(() => []), body = []; const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) { if (a.state !== 'WANDER') { W.setState(a, 'WANDER', 30); } W.update(DT, far, cam); a.root.updateMatrixWorld(true); feet.forEach((b, k) => { b.getWorldPosition(v); const wx = v.x, wz = v.z; a.root.worldToLocal(v); track[k].push([wx, v.y, wz]); }); body.push([a.pos.x, a.pos.z, a.vel || 0]); }
    W.ctl.forceFull = false; W.setState(a, 'IDLE', 2);
    let slide = 0, spd = 0, cnt = 0; const perFoot = [];
    track.forEach((tr, k) => { const lo = Math.min(...tr.map((p) => p[1])), th = lo + Math.max(0.01, 0.02 * a.spec.h); let fs = 0, bs = 0, c = 0;
      for (let i = 1; i < tr.length; i++) { if (body[i][2] < 0.6 * a.spec.walk) continue; if (tr[i][1] < th && tr[i - 1][1] < th) { fs += Math.hypot(tr[i][0] - tr[i - 1][0], tr[i][2] - tr[i - 1][2]) / DT; bs += Math.hypot(body[i][0] - body[i - 1][0], body[i][1] - body[i - 1][1]) / DT; c++; } }
      perFoot.push({ bone: feet[k].name, stanceFrames: c, ratio: c ? r3(fs / bs) : null }); slide += fs; spd += bs; cnt += c; });
    const dist = Math.hypot(body[body.length - 1][0] - body[0][0], body[body.length - 1][1] - body[0][1]);
    return { sp, gait: P.gait && !P.gait.off ? 'b5' : 'b4', walkSpeed: a.spec.walk, cs: r3(a.spec.cs), lineM: best.d, walkedM: r3(dist), stanceFrames: cnt, slideRatio: cnt ? r3(slide / spd) : null, perFoot };
  }
  P.b5 = { CAMS, matrix, footSlide, save, r3 };
}
