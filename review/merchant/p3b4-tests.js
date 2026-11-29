// Merchant Citadel P3-B batch 4: reproducible benchmark and QA helpers (real browser, scripted; results POSTed to evidence/).
export function installB4Tests(P) {
  const { camera, renderer } = P; const I = P.island, DT = 1 / 60;
  const mc = new MessageChannel(); const sleep = () => new Promise((r) => { mc.port1.onmessage = () => r(); mc.port2.postMessage(0); });
  const save = async (name, data) => { await fetch('/__save?name=' + encodeURIComponent(name), { method: 'POST', body: JSON.stringify(data, null, 1) }); };
  const r3 = (v) => Math.round(v * 1000) / 1000, pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
  // eight QA cameras (the brief's list): gameplay follow cameras and free cameras; identical for every configuration
  const play = (x, n, yaw, steps = 90) => () => { P.sim.frozenCamera = false; P.teleport(x, -n, yaw); for (let i = 0; i < steps; i++) P.stepSim(DT); };
  const free = (p, look, fov = 50) => () => { I.setCam(p, look, fov); };
  const H = (x, n) => P.heightAt(x, -n);
  const CAMS = () => ({
    'arrival court': play(0, -16, 0), 'exchange hall': play(0, 75.4, 0), 'caravan green': play(-44, 16, Math.PI / 2), 'counting crag': play(36, 101, Math.PI * 0.9), 'tea terraces': play(60, 55.5, -Math.PI / 2),
    'cloudfall': free([84, 64, H(84, 64) + 1.65], [92, 64, -14], 62), 'sky quay': play(5, -50, Math.PI), 'island aerial': free([0, -180, 120], [20, 30, -10], 50),
  });
  // frame statistics for one camera: GPU-complete frame time (render + 1x1 read-back), p50 / p95 / max / stddev, calls and triangles of the main frame
  async function bench(label, setup, { frames = 150, warm = 30 } = {}) {
    const m = await I.measure(label, setup, { frames, warm }); return m;
  }
  async function matrix(tag = '', names = null) {
    const cams = CAMS(), out = { when: new Date().toISOString(), url: location.search, tag, cases: {} };
    for (const [k, f] of Object.entries(cams)) { if (names && !names.includes(k)) continue; const m = await bench(k, f); const fs = P.isl.flora ? P.isl.flora.stats : null;
      out.cases[k] = { p50: m.frame_complete_ms.p50, p95: m.frame_complete_ms.p95, max: m.frame_complete_ms.max, cpu_p50: m.cpu_submit_ms.p50, calls: m.calls, triangles: m.triangles, flora_drawn: fs && fs.drawn, flora_culled: fs && fs.culled, flora_seen: fs && fs.seen, flora_ms_per_update: fs && fs.updates ? r3(fs.ms / fs.updates) : null }; await sleep(); }
    if (tag) await save('p3b4-matrix' + tag + '.json', out); return out;
  }
  P.b4 = { matrix, bench, CAMS, save, sleep, r3, pct };
}
