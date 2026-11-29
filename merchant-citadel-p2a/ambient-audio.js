// Merchant Citadel P3-C: environmental audio, preview-side and independent (no global audio framework, no music, no crowd).
// Every sound is synthesised at run time with the Web Audio API from project-owned code: no recorded sample, download or third-party licence is involved.
//   * Starts only after a player gesture (first key press, click or touch, or the Sound button): browsers block audio before that anyway.
//   * Beds (non-positional, cross-faded by zone with 1.5-3 s time constants): wind (everywhere, stronger at the rims, the quay and the high ground),
//     grass rustle (Caravan Green, Tea Terraces, Counting Crag).
//   * Positional sources (HRTF-free equal-power panners, inverse distance roll-off): Cloudfall roar, lip spray and stream babble.
//   * Events, scheduled at random intervals (no fixed loop) and placed in the world: birdsong, a distant Exchange Hall bell, timber creaks (bazaar stalls,
//     cargo shed, crane: denser while the jib is slewing), rope groans at the barge moorings, cloth flaps in gusts (bazaar awnings, quay flag and banners),
//     and calls from the actual animals near the player (sheep and lambs, chicks, cows), at the animal's position.
//   * UI: a small Sound button with a volume slider (bottom left). Mute and volume persist in localStorage when available. `?audio=0` removes the module.
// Coordinates: plan x east, n north; Three.js (x, y up, z = -n).
export function installAmbientAudio(P, { params } = {}) {
  if (params.get('audio') === '0' || params.get('p3c') === '0') return null;
  const st = { started: false, muted: false, volume: 0.7, ctx: null, ms: 0, updates: 0, events: {}, zones: {} };
  try { const v = JSON.parse(localStorage.getItem('mc-audio') || 'null'); if (v) { st.muted = !!v.muted; st.volume = Math.min(1, Math.max(0, +v.volume || 0.7)); } } catch (e) { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem('mc-audio', JSON.stringify({ muted: st.muted, volume: st.volume })); } catch (e) { /* storage unavailable */ } };

  // ---------------------------------------------------------------- UI
  const ui = document.createElement('div'); ui.id = 'mc-audio';
  ui.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:30;display:flex;gap:8px;align-items:center;padding:6px 10px;border-radius:8px;background:rgba(20,24,30,.62);color:#f3efe6;font:13px/1.2 system-ui,sans-serif;user-select:none';
  const btn = document.createElement('button'); btn.type = 'button'; btn.style.cssText = 'all:unset;cursor:pointer;padding:2px 4px;min-width:82px';
  const vol = document.createElement('input'); vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.value = String(Math.round(st.volume * 100)); vol.setAttribute('aria-label', 'Ambient volume'); vol.style.cssText = 'width:90px;accent-color:#d9b46a';
  ui.append(btn, vol); document.body.appendChild(ui);
  const label = () => { btn.textContent = !st.started ? 'Sound: tap to start' : st.muted ? 'Sound: off' : 'Sound: on'; btn.setAttribute('aria-pressed', String(st.started && !st.muted)); };
  label();

  // ---------------------------------------------------------------- graph
  let ctx, master, out, noise = {}, beds = {}, srcs = {};
  const T = P.T, cam = P.camera;
  function makeNoise(kind, seconds) {                                   // white / pink / brown noise buffers of different lengths, so loops never line up
    const n = Math.floor(ctx.sampleRate * seconds), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, br = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w;
      else if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
      else { br = (br + 0.02 * w) / 1.02; d[i] = br * 3.5; } }
    const f = Math.min(2000, n >> 3); for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }   // seamless wrap
    return b;
  }
  const loop = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(ctx.currentTime, Math.random() * buf.duration); return s; };
  const panner = (x, y, z, ref = 8, roll = 1.1, max = 600) => { const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; p.maxDistance = max;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z); return p; };
  const at = (x, n, y) => [x, y ?? P.heightAt(x, -n) + 1.2, -n];

  function start() {
    if (st.started) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); st.ctx = ctx; st.started = true;
    master = ctx.createGain(); master.gain.value = 0; const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    master.connect(comp); comp.connect(ctx.destination); out = master;
    noise = { white: makeNoise('white', 7.3), pink: makeNoise('pink', 11.1), brown: makeNoise('brown', 13.7) };
    // wind bed: pink noise through a band-pass whose centre and level wander on two slow random walks (gusts)
    { const s = loop(noise.pink), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.6; const g = ctx.createGain(); g.gain.value = 0;
      const s2 = loop(noise.brown), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; const g2 = ctx.createGain(); g2.gain.value = 0.5;
      s.connect(bp).connect(g); s2.connect(lp).connect(g2).connect(g); g.connect(out); beds.wind = { g, bp, lp }; }
    // grass rustle: high-passed white noise, gust-modulated
    { const s = loop(noise.white), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2600; const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 5200; pk.gain.value = 4;
      const g = ctx.createGain(); g.gain.value = 0; s.connect(hp).connect(pk).connect(g).connect(out); beds.grass = { g }; }
    // Cloudfall: roar (brown, low-passed) at the falling column, spray (white, high band) at the lip, babble (band-passed white with a wobbling centre) on the stream
    { const p = panner(91, -16, -64, 16, 1.05), s = loop(noise.brown), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 650; const s2 = loop(noise.pink), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.4;
      const g = ctx.createGain(); g.gain.value = 1.4; const g2 = ctx.createGain(); g2.gain.value = 0.6; s.connect(lp).connect(g); s2.connect(bp).connect(g2).connect(g); g.connect(p).connect(out); srcs.roar = { p, g }; }
    { const p = panner(90, -7.2, -64, 6, 1.3), s = loop(noise.white), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3600; const g = ctx.createGain(); g.gain.value = 0.35; s.connect(hp).connect(g).connect(p).connect(out); srcs.spray = { p, g }; }
    { const p = panner(82, -6.8, -64, 5, 1.4), s = loop(noise.white), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 2.2; const g = ctx.createGain(); g.gain.value = 0.5;
      s.connect(bp).connect(g).connect(p).connect(out); srcs.stream = { p, g, bp }; }
    applyVolume(); schedule(); label();
  }
  function applyVolume() { if (!ctx) return; master.gain.setTargetAtTime(st.muted ? 0 : st.volume * 0.9, ctx.currentTime, 0.25); }
  btn.addEventListener('click', (e) => { e.stopPropagation(); if (!st.started) { start(); } else { st.muted = !st.muted; applyVolume(); save(); } if (ctx && ctx.state === 'suspended') ctx.resume(); label(); });
  vol.addEventListener('input', () => { st.volume = vol.value / 100; if (!st.started) start(); else applyVolume(); save(); });
  vol.addEventListener('keydown', (e) => e.stopPropagation());
  const gesture = () => { if (!st.started) start(); else if (ctx.state === 'suspended') ctx.resume(); };
  for (const ev of ['keydown', 'pointerdown', 'touchstart']) window.addEventListener(ev, gesture, { passive: true });

  // ---------------------------------------------------------------- one-shot voices
  const env = (g, t, a, peak, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  const count = (k) => { st.events[k] = (st.events[k] || 0) + 1; };
  function chirp(pos, t, f0, f1, dur, level) { const o = ctx.createOscillator(), m = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain(), p = panner(...pos, 3, 1.2);
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); m.frequency.value = 30 + Math.random() * 60; mg.gain.value = f0 * 0.08;
    m.connect(mg).connect(o.frequency); env(g, t, 0.008, level, dur); o.connect(g).connect(p).connect(out); o.start(t); m.start(t); o.stop(t + dur + 0.05); m.stop(t + dur + 0.05); }
  function birdsong(pos) { const t = ctx.currentTime + 0.05, kind = Math.random(), n = 2 + Math.floor(Math.random() * 5); let tt = t; const base = 2600 + Math.random() * 1800;
    for (let i = 0; i < n; i++) { const up = kind < 0.5 ? 1.25 : 0.8, d = 0.06 + Math.random() * 0.09; chirp(pos, tt, base * (0.9 + 0.2 * Math.random()), base * up, d, 0.12 + 0.08 * Math.random()); tt += d + 0.03 + Math.random() * 0.08; }
    count('bird'); }
  function bell(pos) { const t = ctx.currentTime + 0.05, f = 392, p = panner(...pos, 30, 0.9, 900);
    for (const [r, a, d] of [[0.5, 0.5, 6], [1, 1, 4.5], [1.183, 0.6, 3.2], [1.506, 0.45, 2.6], [2, 0.5, 2.2], [2.514, 0.28, 1.6], [2.662, 0.22, 1.4], [3.011, 0.16, 1.1]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f * r * (1 + (Math.random() - 0.5) * 0.002); env(g, t, 0.004, 0.22 * a, d); o.connect(g).connect(p); o.start(t); o.stop(t + d + 0.1); }
    p.connect(out); count('bell'); }
  function creak(pos, level = 0.25, pitch = 1) { const t = ctx.currentTime + 0.03, dur = 0.35 + Math.random() * 0.9, o = ctx.createOscillator(), bp = ctx.createBiquadFilter(), bp2 = ctx.createBiquadFilter(), g = ctx.createGain(), p = panner(...pos, 4, 1.3);
    o.type = 'sawtooth'; const r0 = (35 + Math.random() * 45) * pitch; o.frequency.setValueAtTime(r0, t);                           // stick-slip pulse rate wanders
    for (let k = 1; k <= 6; k++) o.frequency.linearRampToValueAtTime(r0 * (0.7 + Math.random() * 0.8), t + dur * k / 6);
    bp.type = 'bandpass'; bp.frequency.value = (420 + Math.random() * 500) * pitch; bp.Q.value = 6; bp2.type = 'bandpass'; bp2.frequency.value = bp.frequency.value * 2.3; bp2.Q.value = 4;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(level, t + dur * 0.2); g.gain.linearRampToValueAtTime(level * 0.6, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(bp).connect(g); o.connect(bp2).connect(g); g.connect(p).connect(out); o.start(t); o.stop(t + dur + 0.05); count('creak'); }
  function groan(pos) { creak(pos, 0.22, 0.55); const t = ctx.currentTime + 0.1, o = ctx.createOscillator(), g = ctx.createGain(), p = panner(...pos, 4, 1.3); o.type = 'triangle';      // rope thrum under the creak
    o.frequency.setValueAtTime(70 + Math.random() * 20, t); o.frequency.linearRampToValueAtTime(60 + Math.random() * 15, t + 1.2); env(g, t, 0.15, 0.08, 1.1); o.connect(g).connect(p).connect(out); o.start(t); o.stop(t + 1.4); count('rope'); }
  function flap(pos, level = 0.3) { const t = ctx.currentTime + 0.02, dur = 0.5 + Math.random() * 1.2, s = ctx.createBufferSource(); s.buffer = noise.white; const bp = ctx.createBiquadFilter(), am = ctx.createOscillator(), amg = ctx.createGain(), g = ctx.createGain(), p = panner(...pos, 4, 1.3);
    bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 900; bp.Q.value = 0.9; am.frequency.value = 7 + Math.random() * 7; amg.gain.value = level * 0.5; g.gain.value = 0;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level * 0.5, t + 0.08); g.gain.linearRampToValueAtTime(0, t + dur); am.connect(amg).connect(g.gain);
    s.connect(bp).connect(g).connect(p).connect(out); s.start(t, Math.random() * 5); s.stop(t + dur + 0.05); am.start(t); am.stop(t + dur + 0.05); count('cloth'); }
  function voice(pos, f0, dur, formants, vib, level, glide = 1) { const t = ctx.currentTime + 0.03, o = ctx.createOscillator(), v = ctx.createOscillator(), vg = ctx.createGain(), g = ctx.createGain(), p = panner(...pos, 3, 1.2);
    o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * glide, t + dur); v.frequency.value = vib[0]; vg.gain.value = f0 * vib[1]; v.connect(vg).connect(o.frequency);
    const mix = ctx.createGain(); mix.gain.value = 1; for (const [f, q, a] of formants) { const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; const fg = ctx.createGain(); fg.gain.value = a; o.connect(bp).connect(fg).connect(mix); }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + 0.06); g.gain.setValueAtTime(level, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    mix.connect(g).connect(p).connect(out); o.start(t); v.start(t); o.stop(t + dur + 0.05); v.stop(t + dur + 0.05); }
  const CALLS = {
    Sheep: (pos) => { voice(pos, 260 + Math.random() * 60, 0.7 + Math.random() * 0.4, [[750, 5, 1], [1150, 6, 0.6], [2500, 8, 0.25]], [6.5, 0.05], 0.22, 0.92); count('sheep'); },
    Lamb: (pos) => { voice(pos, 420 + Math.random() * 80, 0.55, [[900, 5, 1], [1500, 6, 0.5]], [7, 0.06], 0.18, 0.95); count('lamb'); },
    Cow: (pos) => { voice(pos, 105 + Math.random() * 20, 1.5, [[380, 4, 1], [700, 5, 0.35]], [3, 0.01], 0.3, 1.12); count('cow'); },
    Chick: (pos) => { const t = ctx.currentTime; for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) chirp(pos, t + 0.05 + i * 0.18, 4300, 3300, 0.09, 0.06); count('chick'); },
  };

  // ---------------------------------------------------------------- zones (weights from the player position), event scheduler
  const ZONES = { quay: [[5, -52], 34, 52], bazaar: [[0, 45], 26, 42], green: [[-44, 16], 26, 45], tea: [[52, 55], 22, 38], crag: [[36, 101], 18, 34], fall: [[86, 64], 18, 60], court: [[0, -16], 12, 24] };
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  let PX = 0, PN = 0;
  function weights() { const p = P.character && P.character.root ? P.character.root.position : cam.position; PX = p.x; PN = -p.z; const w = {};
    for (const [k, [[x, n], r0, r1]] of Object.entries(ZONES)) w[k] = 1 - sm(r0, r1, Math.hypot(PX - x, PN - n)); return w; }
  const near = (r) => { const a = Math.random() * 6.283, d = 6 + Math.random() * r; return [PX + Math.cos(a) * d, PN + Math.sin(a) * d]; };
  const timers = {};
  function every(k, lo, hi, fn) { const go = () => { if (st.started) { try { fn(); } catch (e) { /* a skipped voice is harmless */ } } timers[k] = setTimeout(go, (lo + Math.random() * (hi - lo)) * 1000); }; timers[k] = setTimeout(go, (lo + Math.random() * (hi - lo)) * 1000 * 0.5); }
  function schedule() {
    every('bird', 2.5, 7, () => { const w = st.zones, rate = 0.25 + 0.75 * Math.max(w.green, w.tea, w.crag, 0.25 * (1 - w.quay)); if (Math.random() < rate) { const [x, n] = near(22); birdsong(at(x, n, P.heightAt(x, -n) + 3 + Math.random() * 6)); } });
    every('bell', 55, 140, () => bell([0, 15, -80]));
    every('creakQ', 2.5, 7, () => { const w = st.zones.quay; if (w < 0.05) return; const cr = P.skyQuay && P.skyQuay.crane, slewing = cr ? Math.abs(cr.dth) / 0.052 : 0; const spots = [[25.8, -47, 6], [22.6, -47, 1.8], [22.6, -59.5, 2.5], [35.6, -48, 2]];
      const s = spots[Math.random() < 0.35 + 0.4 * slewing ? (Math.random() < 0.6 ? 0 : 1) : 2 + Math.floor(Math.random() * 2)]; creak(at(s[0], s[1], -3 + s[2]), 0.28 * (0.6 + 0.6 * slewing)); });
    every('rope', 4, 11, () => { if (st.zones.quay < 0.05) return; const m = [[30, -40.5], [30, -56], [30, -49.3]][Math.floor(Math.random() * 3)]; groan(at(m[0], m[1], -2.2)); });
    every('creakB', 6, 15, () => { if (st.zones.bazaar < 0.05) return; const [x, n] = near(14); creak(at(x, n), 0.12, 1.25); });
    every('cloth', 3.5, 9, () => { const w = st.zones; if (w.bazaar > 0.1) { const [x, n] = near(12); flap(at(x, n, P.heightAt(x, -n) + 2.8), 0.22); }
      if (w.quay > 0.1 && st.gust > 0.55) { const s = [[5, -70, 16.8], [-9.6, -37.2, -0.6], [34, -53, 0.2], [-14.7, -45.9, 2.4]][Math.floor(Math.random() * 4)]; flap([s[0], s[2], -s[1]], 0.3); } });
    every('animal', 3, 8, () => { const W = P.wild; if (!W || !W.agents) return; const c = W.agents.filter((a) => CALLS[a.sp] && Math.hypot(a.pos.x - PX, -a.pos.z - PN) < 38);   // a.sp is the species name
      if (!c.length) return; const a = c[Math.floor(Math.random() * c.length)], nm = a.sp; if (nm === 'Cow' && Math.random() < 0.6) return; CALLS[nm]([a.pos.x, a.pos.y + 0.8, a.pos.z]); });
  }

  // ---------------------------------------------------------------- per frame: listener, beds (zone cross-fades every 200 ms)
  const fwd = new T.Vector3(), up = new T.Vector3(); let lastZ = 0, gustA = 0.5, gustB = 0.5; st.gust = 0.5;
  function update() {
    if (!st.started || !ctx) return; const t0 = performance.now(), L = ctx.listener, t = ctx.currentTime;
    fwd.set(0, 0, -1).applyQuaternion(cam.quaternion); up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    if (L.positionX) { L.positionX.setTargetAtTime(cam.position.x, t, 0.05); L.positionY.setTargetAtTime(cam.position.y, t, 0.05); L.positionZ.setTargetAtTime(cam.position.z, t, 0.05);
      L.forwardX.setTargetAtTime(fwd.x, t, 0.05); L.forwardY.setTargetAtTime(fwd.y, t, 0.05); L.forwardZ.setTargetAtTime(fwd.z, t, 0.05); L.upX.setTargetAtTime(up.x, t, 0.05); L.upY.setTargetAtTime(up.y, t, 0.05); L.upZ.setTargetAtTime(up.z, t, 0.05); }
    else { L.setPosition(cam.position.x, cam.position.y, cam.position.z); L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z); }
    const now = performance.now();
    if (now - lastZ > 200) { lastZ = now; const w = st.zones = weights();
      gustA = Math.min(1, Math.max(0, gustA + (Math.random() - 0.5) * 0.16)); gustB = Math.min(1, Math.max(0, gustB + (Math.random() - 0.5) * 0.08)); const gust = st.gust = 0.35 + 0.65 * (0.6 * gustA + 0.4 * gustB);
      const rim = Math.min(1, Math.max(w.quay, w.crag * 0.9, w.tea * 0.6, w.fall * 0.5, (P.character ? P.character.root.position.y : 0) > 8 ? 0.6 : 0));
      beds.wind.g.gain.setTargetAtTime((0.05 + 0.13 * rim) * gust, t, 1.6); beds.wind.bp.frequency.setTargetAtTime(280 + 520 * gust, t, 2.5);
      beds.grass.g.gain.setTargetAtTime(0.05 * Math.max(w.green, w.tea * 0.8, w.crag * 0.6) * gust * gust, t, 1.5);
      srcs.stream.bp.frequency.setTargetAtTime(700 + Math.random() * 900, t, 0.08); }
    st.ms += performance.now() - t0; st.updates++;
  }
  // evidence helper: a MediaStream of the audio output (the review recorder mixes it with the canvas)
  function stream() { if (!ctx) return null; if (!st.dest) { st.dest = ctx.createMediaStreamDestination(); master.connect(st.dest); } return st.dest.stream; }
  const tk = P.isl.tick.bind(P.isl); P.isl.tick = (t, c) => { tk(t, c); update(); };   // runs with the island tick (every rendered frame)
  const api = { state: st, start, update, stream, setMuted: (m) => { st.muted = m; applyVolume(); label(); save(); }, stats: () => ({ started: st.started, state: ctx && ctx.state, msPerUpdate: st.updates ? st.ms / st.updates : 0, updates: st.updates, events: st.events, zones: st.zones, sampleRate: ctx && ctx.sampleRate, baseLatency: ctx && ctx.baseLatency }) };
  return api;
}
