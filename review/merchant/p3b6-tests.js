// Merchant Citadel P3-B batch 6: Sky Quay QA helpers (real browser, the game's own controller via the batch 1 walk(); scripted, reproducible).
// Works with and without the district (?quay=b5), so before / after views and benchmarks use identical cameras.
export function installB6Tests(P) {
  const I = P.island, DT = 1 / 60, r3 = (v) => Math.round(v * 1000) / 1000, H = (x, n) => P.heightAt(x, -n);
  const save = async (name, data) => { await fetch('/__save?name=' + encodeURIComponent(name), { method: 'POST', body: JSON.stringify(data, null, 1) }); };
  const play = (x, n, yaw, steps = 90) => () => { P.sim.frozenCamera = false; P.teleport(x, -n, yaw); for (let i = 0; i < steps; i++) P.stepSim(DT); };
  const free = (p, look, fov = 50) => () => { I.setCam(p, look, fov); };
  const eye = (x, n) => H(x, n) + 1.65;
  // matched views (identical for before and after); yaw 0 faces north, PI faces south, -PI/2 faces east
  const VIEWS = () => ({
    'district aerial': free([5, -125, 62], [7, -50, -3], 50),
    'district top': free([6, -60, 88], [6, -53, -3], 52),
    'arrival court approach': play(0, -18, Math.PI),
    'quay to town': play(5, -64, 0),
    'main route (ramp foot)': free([1, -37.5, eye(1, -37.5)], [5, -66, -1], 62),
    'cargo yard (player height)': free([12.5, -37.5, eye(12.5, -37.5)], [26, -52, -2.2], 62),
    'cargo yard (play)': play(14, -47, -Math.PI / 2),
    'landmark tower': free([0.5, -54.5, eye(0.5, -54.5)], [5, -70, 4.5], 58),
    'mooring edge': free([15.5, -66.5, eye(15.5, -66.5)], [33, -48, 1.5], 60),
    'tower from the prow': free([5, -77.2, eye(5, -77.2)], [5, -69, 6.5], 62),
    'mooring edge (play)': play(24, -52.5, -Math.PI / 2),
    'bonded store lane': free([-7.5, -60, eye(-7.5, -60)], [-11, -42, -0.5], 60),
    'quay office threshold': free([2, -46, eye(2, -46)], [-11, -34, 0], 60),
    'integration south-west': free([-70, -110, 30], [8, -50, -2], 45),
    'barge from the court': free([24, -22, 1.65], [36, -50, 4], 55),
    'island aerial': free([0, -180, 120], [20, 30, -10], 50),
    'low aerial': free([120, 10, 28], [30, 60, -4], 55),
    'distant profile': free([430, 40, -10], [5, 40, -24], 30),
  });
  const BENCH = ['arrival court approach', 'quay to town', 'cargo yard (play)', 'mooring edge (play)', 'island aerial', 'low aerial', 'distant profile', 'district aerial'];
  async function matrix(tag = '', names = BENCH, opts = {}) {
    const views = VIEWS(), out = { when: new Date().toISOString(), url: location.search, tag, dpr: devicePixelRatio, size: [innerWidth, innerHeight], cases: {} };
    for (const k of names) { P.input.pitch = P.b5 ? P.input.pitch : P.input.pitch; const m = await I.measure(k, views[k], { frames: opts.frames || 150, warm: opts.warm || 30 }); const mem = P.renderer.info.memory;
      out.cases[k] = { p50: m.frame_complete_ms.p50, p95: m.frame_complete_ms.p95, max: m.frame_complete_ms.max, cpu_p50: m.cpu_submit_ms.p50, calls: m.calls, triangles: m.triangles, textures: mem.textures, geometries: mem.geometries,
        quay_props_hidden: P.skyQuay ? P.skyQuay.propsHidden : null, quay_shadow_box: P.skyQuay ? P.skyQuay.shadowMode : 'town' };
      await P.b4.sleep(); }
    if (tag) await save('p3b6-matrix-' + tag + '.json', out); return out;
  }
  // Sky Quay navigation (plan x, n): real controller walks, edges, blocked gangway, clearance of the main route
  const QROUTES = {
    'court -> ramp -> berth -> tower door': [[0, -18], [0, -30], [0, -37.5], [5, -52], [5, -66.8]],
    'tower door -> court (return)': [[5, -66.8], [5, -52], [0, -38], [0, -30], [0, -18]],
    'berth -> prow lookout (behind the tower)': [[5, -52], [12, -64], [11, -73], [5, -76.5]],
    'ramp foot -> bonded store lane -> back': [[0, -38], [-8.2, -43], [-8.2, -57], [-3, -60], [0, -40]],
    'ramp foot -> quay office door': [[0, -38], [-8.5, -38.6], [-15, -37.0]],
    'berth -> cargo yard aisle -> crane': [[5, -52], [16.3, -44.1], [23.8, -44.1]],
    'yard -> shed floor -> berth': [[15.8, -55], [23.7, -55.6], [23.7, -60.6], [23.7, -55.6], [5, -58]],
    'run: court -> prow -> court': [[0, -18], [0, -36], [5, -60], [5, -66.8], [0, -36], [0, -18]],
  };
  async function testQuay(tag = '') {
    const out = { when: new Date().toISOString(), url: location.search, routes: {}, edges: {}, gangway: null, clearance: null };
    for (const [k, pts] of Object.entries(QROUTES)) { out.routes[k] = I.walk(k, pts, { run: k.startsWith('run') }); await P.b4.sleep(); }
    // edge pushes: sprint at the rim / rails from inside; must stop on the island, never fall
    const pushes = { 'west rail between office and store': [[-12, -40], [-30, -40]], 'west rail south of the store': [[-12, -60], [-30, -60]], 'prow tip': [[5, -66], [5, -95]], 'prow south-west': [[2, -70], [-20, -90]],
      'prow south-east': [[10, -70], [30, -90]], 'east rail south of the shed': [[20, -64], [40, -66]], 'east rail at the bollards (north)': [[24, -40], [40, -40]], 'gangway gate': [[24, -51.5], [40, -51.5]] };
    for (const [k, [a, b]] of Object.entries(pushes)) { const r = I.walk(k, [a, b], { run: true, maxSeconds: 20 }); const p = P.character.root.position;
      out.edges[k] = { end: r.end, falls: r.falls ?? null, recovered: r.recovered_by_fall_recovery, onSupport: I.reach ? undefined : undefined, endX: r3(p.x), endN: r3(-p.z), endY: r3(p.y), onIsland: P.isl.walkable(p.x, p.z) };
      await P.b4.sleep(); }
    out.gangway = out.edges['gangway gate'];
    // clearance of the main route: free width across the route at sample points (proxy-based, radius 0.34)
    const blocked = (x, n) => P.isl.collision.blocked(x, -n, P.walkObs);
    const width = (x, n, dx, dn) => { let a = 0, b = 0; while (a < 30 && !blocked(x - dx * a, n - dn * a)) a += 0.1; while (b < 30 && !blocked(x + dx * b, n + dn * b)) b += 0.1; return r3(a + b); };
    out.clearance = { 'ramp foot (n -38)': width(0, -38, 1, 0), 'berth centre (n -52)': width(5, -52, 1, 0), 'between berth and tower (n -62)': width(5, -62, 1, 0), 'lane at the store (x -8.5, n -50)': width(-8.6, -50, 1, 0),
      'yard aisle (x 20, n -44.1)': width(20, -44.1, 0, 1), 'tower side, west (n -70)': width(0, -70, 1, 0) };
    if (tag) await save('p3b6-quay-nav-' + tag + '.json', out); return out;
  }
  // camera at the district's tight spots: follow camera distance while standing at each spot and turning 360 degrees
  async function testCamera(tag = '') {
    const spots = { 'lane by the store doors': [-8.4, -50], 'office door': [-15, -37.4], 'yard aisle': [20.5, -44.1], 'under the shed': [23.3, -59], 'tower door': [5, -67], 'behind the tower': [5, -75], 'between pier and office': [-9.6, -39] };
    const out = {}; const origin = new P.T.Vector3();
    for (const [k, [x, n]] of Object.entries(spots)) { P.teleport(x, -n, 0); for (let i = 0; i < 40; i++) P.stepSim(DT); let mn = 99, mx = 0, s = 0, c = 0;
      for (let i = 0; i < 240; i++) { P.input.yaw += 2 * Math.PI / 240; P.stepSim(DT); const q = P.character.root.position; origin.set(q.x, q.y + 1.25, q.z); const d = P.camera.position.distanceTo(origin); mn = Math.min(mn, d); mx = Math.max(mx, d); s += d; c++; }
      out[k] = { min_m: r3(mn), max_m: r3(mx), mean_m: r3(s / c) }; await P.b4.sleep(); }
    if (tag) await save('p3b6-camera-spots-' + tag + '.json', out); return out;
  }
  // the batch 1 prow jump (sprint + repeated jumps toward the void) started at (5, -70), which is now inside SQ-03: the same test from three starts on the prow apron
  async function testProwJump(tag = '') {
    const out = {}; const pos = () => P.character.root.position;
    for (const [k, x, n, yaw] of [['south, behind the tower', 5, -74.6, Math.PI], ['south-west', 0, -72.5, Math.PI * 0.8], ['south-east', 11, -72.5, -Math.PI * 0.8]]) {
      P.teleport(x, -n, yaw); P.input.keys.clear(); let left = false, minY = 99;
      for (let i = 0; i < 60 * 6; i++) { P.input.yaw = yaw; P.input.keys.add('w'); P.input.keys.add('shift'); P.stepSim(DT, i % 40 === 0); minY = Math.min(minY, pos().y); if (P.heightAt(pos().x, pos().z) < -50 && pos().y < -3) left = true; }
      P.input.keys.clear(); out[k] = { start: [x, n], left_island: left, end: [r3(pos().x), r3(-pos().z), r3(pos().y)], min_y: r3(minY), on_walkable: P.isl.walkable(pos().x, pos().z) }; await P.b4.sleep(); }
    if (tag) await save('p3b6-prow-jump-' + tag + '.json', out); return out;
  }
  P.b6 = { VIEWS, BENCH, matrix, QROUTES, testQuay, testCamera, testProwJump, save };
}
