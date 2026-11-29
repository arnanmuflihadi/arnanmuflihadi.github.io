// Merchant Citadel P3-C: QA helpers (real browser, scripted, reproducible). Works with ?p3c=0 (the batch 6 baseline) so before / after use identical cameras.
export function installP3CTests(P) {
  const I = P.island, PITCH0 = P.input.pitch, DT = 1 / 60, r3 = (v) => Math.round(v * 1000) / 1000, H = (x, n) => P.heightAt(x, -n);
  const save = async (name, data) => { await fetch('/__save?name=' + encodeURIComponent(name), { method: 'POST', body: JSON.stringify(data, null, 1) }); };
  const play = (x, n, yaw, steps = 90) => () => { P.sim.frozenCamera = false; P.teleport(x, -n, yaw); for (let i = 0; i < steps; i++) P.stepSim(DT); };
  const free = (p, look, fov = 50) => () => { I.setCam(p, look, fov); };
  const eye = (x, n) => H(x, n) + 1.65;
  // the ten areas of the P3-C brief (batch 4 / 5 / 6 cameras where they exist, unchanged) + the P3-C close-ups
  const AREAS = () => ({
    'arrival court': play(0, -16, 0), 'merchant bazaar': play(0, 40, 0), 'counting crag': play(36, 101, Math.PI * 0.9), 'caravan green': play(-44, 16, Math.PI / 2),
    'tea terraces': play(60, 55.5, -Math.PI / 2), 'cloudfall': free([84, 64, H(84, 64) + 1.65], [92, 64, -14], 62), 'sky quay': play(5, -50, Math.PI),
    'island aerial': free([0, -180, 120], [20, 30, -10], 50), 'low aerial': free([120, 10, 28], [30, 60, -4], 55), 'distant profile': free([430, 40, -10], [5, 40, -24], 30),
  });
  const VIEWS = () => ({ ...P.b6.VIEWS(), ...AREAS(),
    'whole citadel aerial': free([-150, -150, 140], [10, 40, -5], 45),
    'quay ground: store lane': free([-7.0, -63.0, eye(-7.0, -63.0)], [-7.6, -40, -2.2], 60),
    'quay ground: forecourt and berth': free([2.5, -34.5, H(2.5, -34.5) + 2.4], [6, -58, -3.4], 64),
    'quay ground: yard ruts and stains': free([15.2, -36.6, eye(15.2, -36.6)], [24, -55, -3.2], 62),
    'quay ground: top': free([6, -52, 46], [6, -51.9, -3], 50),
    'barge broadside': free([16.5, -47.5, eye(16.5, -47.5) + 0.6], [35.6, -48, 3.5], 62),
    'barge close (gangway)': free([26.0, -54.5, eye(26.0, -54.5)], [35, -48, 1.2], 66),
    'barge envelope': free([22, -62, 3.0], [35.6, -48, 10.5], 60),
    'ramp from the court': play(2, -26, Math.PI), 'ramp from the quay': play(2, -42, 0),
    'cloudfall (approach)': free([72, 52, H(72, 52) + 3.5], [92, 64, -14], 62), 'tea terraces (overview)': free([40, 30, 14], [64, 58, -4], 55),
    'counting crag (from the meadow)': free([20, 70, H(20, 70) + 2.5], [38, 104, 6], 58), 'quay district overview': free([-30, -100, 40], [8, -52, -4], 48),
  });
  async function matrix(tag = '', names = Object.keys(AREAS()), opts = {}) {
    const views = VIEWS(), W = P.wild, A = P.audio, out = { when: new Date().toISOString(), url: location.search, tag, dpr: P.renderer.getPixelRatio(), size: [innerWidth, innerHeight],
      drawingBuffer_at_start: [P.renderer.domElement.width, P.renderer.domElement.height], requested: [opts.w || 1280, opts.h || 720], run_id: opts.runId || tag || null, config: { wild: !!W, audio: !!A, query: location.search, camera: new URLSearchParams(location.search).get('cam') || 'chase (default)' }, schema: 'p3c-matrix/2', renderer: (() => { const gl = P.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })(), cases: {} };
    for (const k of names) { const wl = W && W.stats, w0 = wl ? { ms: wl.ms, frames: wl.frames } : null, a0 = A ? { ms: A.state.ms, n: A.state.updates } : null;
      P.input.pitch = PITCH0; P.input.keys.clear();                    // follow-camera views depend on the pitch left by earlier steps: pin it (as the batch 5 matrix does)
      const m = await I.measure(k, views[k], { frames: opts.frames || 150, warm: opts.warm || 30, w: opts.w || 1280, h: opts.h || 720 }); const mem = P.renderer.info.memory; const cp = P.camera.position;
      out.cases[k] = { p50: m.frame_complete_ms.p50, p95: m.frame_complete_ms.p95, max: m.frame_complete_ms.max, cpu_p50: m.cpu_submit_ms.p50, calls: m.calls, triangles: m.triangles, textures: mem.textures, geometries: mem.geometries,
        wild_ms_per_update: wl && wl.frames > w0.frames ? r3((wl.ms - w0.ms) / (wl.frames - w0.frames)) : null, wild_visible: wl && wl.visible,
        audio_ms_per_update: A && A.state.updates > a0.n ? r3((A.state.ms - a0.ms) / (A.state.updates - a0.n)) : null, drawing_buffer: m.drawing_buffer_timed, buffer_matches_request: m.buffer_matches_request, drawing_buffer_after_restore: [P.renderer.domElement.width, P.renderer.domElement.height], shadow_mode: P.skyQuay ? P.skyQuay.shadowMode : null, camera: [r3(cp.x), r3(cp.y), r3(cp.z)], pitch: r3(PITCH0) };
      if (opts.noShadow && opts.noShadow.includes(k)) { P.setShadows(false); P.input.pitch = PITCH0; const m2 = await I.measure(k + ' (no shadows)', views[k], { frames: opts.frames || 150, warm: opts.warm || 30, w: opts.w || 1280, h: opts.h || 720 }); P.setShadows(true);
        out.cases[k].p50_no_shadows = m2.frame_complete_ms.p50; out.cases[k].shadow_cost_ms = r3(m.frame_complete_ms.p50 - m2.frame_complete_ms.p50); }
      await P.b4.sleep(); }
    if (tag) await save('p3c-matrix-' + tag + '.json', out); return out;
  }
  // resolution / pixel ratio for a benchmark pass (CSS viewport stays; the drawing buffer follows w x h x dpr)
  function setRes(w, h, dpr = 1) { P.renderer.setPixelRatio(dpr); P.renderer.userSize = true; P.renderer.setSize(w, h, false); P.camera.aspect = w / h; P.camera.updateProjectionMatrix(); return [P.renderer.domElement.width, P.renderer.domElement.height]; }
  function resetRes() { P.renderer.setPixelRatio(1); P.renderer.userSize = false; P.resize(); }
  // ---------------------------------------------------------------- camera traces (sim-stepped, real controller + the shared follow camera, unchanged)
  // first camera-obstacle box met by the nominal full-boom ray (same test as the CAM-01 h2-trace harness: axis boxes grown by 0.28, oriented boxes by their AABB)
  function limiting() {
    const p = P.character.root.position, yaw = P.input.yaw, pitch = P.input.pitch, L = 11.8, dx = Math.sin(yaw) * L, dy = 6.6 + pitch * 3 - 1.25, dz = Math.cos(yaw) * L, o = [p.x, p.y + 1.25, p.z]; let best = { t: 1, name: null };
    for (const b of P.camObs) { const pad = 0.28, lo = [b.x - b.w / 2 - pad, (b.minY ?? -50) - pad, b.z - b.d / 2 - pad], hi = [b.x + b.w / 2 + pad, (b.h ?? 3) + (b.minY != null ? 0 : P.heightAt(b.x, b.z)) + pad, b.z + b.d / 2 + pad], d = [dx, dy, dz];
      let t0 = 0, t1 = 1, ok = true; for (let i = 0; i < 3; i++) { if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) { ok = false; break; } } else { let a = (lo[i] - o[i]) / d[i], c = (hi[i] - o[i]) / d[i]; if (a > c) [a, c] = [c, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) { ok = false; break; } } }
      if (ok && t0 < best.t) best = { t: t0, name: `${b.src || '?'}/${b.group}@${r3(b.x)},${r3(-b.z)}` }; }
    return { free_m: r3(best.t * Math.hypot(dx, dy, dz)), box: best.name };
  }
  function trace(label, { start, yaw, keys = [], frames = 240, orbit = 0, pitch = null, run = false }) {
    P.sim.frozenCamera = false; P.teleport(start[0], -start[1], yaw); if (pitch != null) P.input.pitch = pitch; P.input.keys.clear(); for (let i = 0; i < 60; i++) P.stepSim(DT);
    const rec = [], pos = () => P.character.root.position; let prev = null, maxJump = 0, maxJumpAt = null, minD = 99, boxes = {};
    for (let i = 0; i < frames; i++) { for (const k of keys) P.input.keys.add(k); if (run) P.input.keys.add('shift'); if (orbit) P.input.yaw += orbit * DT; P.stepSim(DT);
      const p = pos(), c = P.camera.position, d = Math.hypot(c.x - p.x, c.y - (p.y + 1.25), c.z - p.z), lim = limiting();
      if (prev != null) { const j = Math.abs(d - prev); if (j > maxJump) { maxJump = j; maxJumpAt = { frame: i, at: [r3(p.x), r3(-p.z)], from: r3(prev), to: r3(d), box: lim.box }; } } prev = d; minD = Math.min(minD, d);
      if (lim.box) boxes[lim.box] = (boxes[lim.box] || 0) + 1;
      if (i % 3 === 0) rec.push([i, r3(p.x), r3(-p.z), r3(d), r3(c.y - p.y), lim.free_m, lim.box, P.skyQuay && P.skyQuay.cut ? r3(P.skyQuay.cut.alpha) : null]); }
    P.input.keys.clear();
    return { label, start, yaw, keys, orbit, frames, min_distance_m: r3(minD), max_jump_m_per_frame: r3(maxJump), max_jump: maxJumpAt, limiting_boxes: boxes, series_cols: ['frame', 'x', 'n', 'cam_dist', 'cam_height_over_player', 'nominal_free_m', 'limiting_box', 'shed_roof_alpha'], series: rec };
  }
  const TRACES = {
    'shed: walk in from the yard (south)': { start: [23.7, -54.0], yaw: Math.PI, keys: ['w'], frames: 200 },
    'shed: stand under, orbit 360': { start: [23.3, -59.0], yaw: 0, orbit: 1.6, frames: 240 },
    'shed: gangway foot to the shed (south-west)': { start: [27.0, -52.0], yaw: Math.PI * 0.8, keys: ['w'], frames: 200 },
    'ramp: court -> quay (walk south)': { start: [2.0, -22.0], yaw: Math.PI, keys: ['w'], frames: 520 },
    'ramp: quay -> court (walk north)': { start: [2.0, -42.0], yaw: 0, keys: ['w'], frames: 520 },
    'ramp: quay -> court (run north)': { start: [2.0, -42.0], yaw: 0, keys: ['w'], run: true, frames: 260 },
    'CAM-04: strafe west at n 58 (start 24, 58, key A)': { start: [24, 58], yaw: 0, keys: ['a'], frames: 300 },
    'CAM-05: orbit next to B16 (start 6, 68)': { start: [6, 68], yaw: 0, orbit: 1.6, frames: 240 },
  };
  async function testTraces(tag = '', names = Object.keys(TRACES)) { const out = { when: new Date().toISOString(), url: location.search, traces: {} };
    for (const k of names) { out.traces[k] = trace(k, TRACES[k]); await P.b4.sleep(); }
    if (tag) await save('p3c-camera-traces-' + tag + '.json', out); return out; }
  P.p3c = { AREAS, VIEWS, matrix, setRes, resetRes, save, trace, TRACES, testTraces, limiting };
}
