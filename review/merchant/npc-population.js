// Merchant Citadel townsfolk (owner request 2026-11-25: "use new character in this island and populate the island with npc"). Preview-side, additive.
//   Bodies: models/npc/npc-kit.glb  = Quaternius Universal Base Characters heads + Modular Character Outfits - Fantasy (CC0), 10 variants on one
//           65-joint rig, ~9k triangles each, base-colour-only materials shared by all variants (docs/planning/merchant-citadel/npc-population/source/build_npc_kit.py)
//   Clips:  models/npc/npc-anims.glb = 26 in-place clips from the Universal Animation Library 1 + 2 (CC0), rotation tracks + root/pelvis translation
//           (build_npc_anims.py). They bind to the bodies by joint name, no retargeting.
//   People: data/npc-population.json (who, where, routine, lines). A routine is a loop of waypoints and stops; a stop plays a clip for a while.
// Behaviour per NPC: walk to the next step (seek + separation from other NPCs and the player + probe-and-turn against the island's real colliders),
// act at stops, turn to talk when the player presses E nearby. Recovery: stuck > 2.5 s -> placed at the target while off screen or far, else skips the step.
// Cost control: < 20 m full mesh (9k tris) + real shadow + mixer every frame; 20-60 m LOD1 (3k tris) + blob shadow + mixer every 2nd frame;
// beyond 60 m hidden (?npcnear= / ?npcfar= tune it) (the routine keeps running, coarsely). Two materials per figure (outfit + body atlas), shared by everyone.
// The player collides with NPCs standing at a stop (small boxes in the shared obstacle list, group 'npc', ignored by the camera); walking NPCs yield,
// and a standing NPC the player keeps pressing against for 0.4 s steps aside (its box is off while it does).
// Flags: ?npcs=0 off · ?npcs=<n> only the first n people · ?npcdebug=1 logs placement nudges.
export async function installNpcPopulation(T, P, { params } = {}) {
  const flag = params && params.get('npcs');
  if (flag === '0' || !P.isl) return null;
  const t0 = performance.now(), loader = {loadAsync:P.io.glb};
  const [data, kit, anims] = await Promise.all([P.io.fetch('data/npc-population.json').then((r) => r.json()), loader.loadAsync('models/npc/npc-kit.glb'), loader.loadAsync('models/npc/npc-anims.glb')]);
  const clips = new Map(anims.animations.map((c) => [c.name, c]));
  // GLTFLoader makes node names unique across the file ('pelvis', 'pelvis_1', ...): restore the joint names the clips target
  const jointNames = new Set(); anims.scene.traverse((o) => { if (o.name) jointNames.add(o.name); });
  const protos = {}; for (const o of [...kit.scene.children]) if (o.name.startsWith('NPC_')) {
    o.position.set(0, 0, 0);
    o.traverse((b) => { if (!b.isBone) return; let nm = b.name; while (!jointNames.has(nm) && /_\d+$/.test(nm)) nm = nm.replace(/_\d+$/, ''); if (jointNames.has(nm)) b.name = nm; });
    o.updateMatrixWorld(true); protos[o.name.slice(4)] = o; }
  const protoH = {}; for (const [k, o] of Object.entries(protos)) { const b = new T.Box3().setFromObject(o); protoH[k] = Math.max(0.5, b.max.y - b.min.y); }
  const specs = data.npcs.slice(0, flag && /^\d+$/.test(flag) ? Number(flag) : data.npcs.length);

  const isl = P.isl, staticObs = P.obstacles.slice();          // NPCs steer against the world only (their own boxes are for the player)
  const blocked = (x, z, r = 0.28) => isl.collision.blocked(x, z, staticObs, r);
  const H = (x, z) => P.heightAt(x, z);
  const group = new T.Group(); group.name = 'NPC_POPULATION'; P.scene.add(group);
  const nudges = [];
  function findFree(x, n, id) {                                                        // plan coords in, three coords out
    const z = -n; if (!blocked(x, z)) return [x, z];
    for (let r = 0.3; r <= 2.7; r += 0.3) for (let a = 0; a < 12; a++) { const xx = x + Math.cos(a * Math.PI / 6) * r, zz = z + Math.sin(a * Math.PI / 6) * r; if (!blocked(xx, zz)) { nudges.push({ id, from: [x, n], to: [+xx.toFixed(2), +(-zz).toFixed(2)], r: +r.toFixed(1) }); return [xx, zz]; } }
    nudges.push({ id, from: [x, n], to: null }); return [x, z];
  }

  // ---------------------------------------------------------------- path planning (computed once per leg at install)
  // clear(a, b): a 0.26 m walker can go straight from a to b (plan coords). plan(a, b): straight if clear, else A* on the town's navigation
  // graph (scene.json nodes / edges, only edges that are actually clear), else A* on a local 0.5 m grid around the two points, then string-pulled.
  const clear = (a, b, r = 0.26) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 0.3)); for (let i = 0; i <= k; i++) { const x = a[0] + (b[0] - a[0]) * i / k, n = a[1] + (b[1] - a[1]) * i / k; if (blocked(x, -n, r)) return false; } return true; };
  const sd = P.sceneData || {}; const G = new Map(); for (const [id, v] of Object.entries(sd.nodes || {})) if (!blocked(v[0], -v[1], 0.26)) G.set(id, { id, p: [v[0], v[1]], adj: [] });
  for (const [a2, b2] of sd.edges || []) { const A = G.get(a2), B = G.get(b2); if (A && B && clear(A.p, B.p)) { const w = Math.hypot(A.p[0] - B.p[0], A.p[1] - B.p[1]); A.adj.push([B, w]); B.adj.push([A, w]); } }
  function astar(starts, goals) {                                                        // starts / goals: [[node, cost]]
    const open = new Map(), best = new Map(), prev = new Map(), goalCost = new Map(goals.map(([g, c]) => [g, c]));
    for (const [nd, c] of starts) { best.set(nd, c); open.set(nd, c); }
    let found = null, foundCost = Infinity;
    while (open.size) { let cur = null, cc = Infinity; for (const [nd, c] of open) if (c < cc) { cur = nd; cc = c; } open.delete(cur);
      if (cc >= foundCost) break; if (goalCost.has(cur) && cc + goalCost.get(cur) < foundCost) { found = cur; foundCost = cc + goalCost.get(cur); }
      for (const [nb, w] of cur.adj) { const nc = cc + w; if (nc < (best.get(nb) ?? Infinity)) { best.set(nb, nc); prev.set(nb, cur); open.set(nb, nc); } } }
    if (!found) return null; const out = []; for (let nd = found; nd; nd = prev.get(nd)) out.unshift(nd.p); return out;
  }
  function gridPath(a, b) {
    const C = 0.5, x0 = Math.min(a[0], b[0]) - 7, n0 = Math.min(a[1], b[1]) - 7, nx = Math.ceil((Math.abs(a[0] - b[0]) + 14) / C), nn = Math.ceil((Math.abs(a[1] - b[1]) + 14) / C);
    if (nx * nn > 16000) return null;
    const free = new Uint8Array(nx * nn); for (let j = 0; j < nn; j++) for (let i = 0; i < nx; i++) free[j * nx + i] = blocked(x0 + i * C, -(n0 + j * C), 0.26) ? 0 : 1;
    const idx = (p) => { const i = Math.round((p[0] - x0) / C), j = Math.round((p[1] - n0) / C); return i >= 0 && j >= 0 && i < nx && j < nn ? j * nx + i : -1; };
    const s = idx(a), g = idx(b); if (s < 0 || g < 0) return null; free[s] = free[g] = 1;
    const dist = new Float32Array(nx * nn).fill(Infinity), from = new Int32Array(nx * nn).fill(-1), done = new Uint8Array(nx * nn); dist[s] = 0; const heap = [[0, s]];
    while (heap.length) { let bi = 0; for (let k = 1; k < heap.length; k++) if (heap[k][0] < heap[bi][0]) bi = k; const [, u] = heap.splice(bi, 1)[0]; if (done[u]) continue; done[u] = 1; if (u === g) break;
      const ui = u % nx, uj = (u - ui) / nx;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const vi = ui + di, vj = uj + dj; if (vi < 0 || vj < 0 || vi >= nx || vj >= nn) continue; const v = vj * nx + vi; if (!free[v] || done[v]) continue; if (di && dj && (!free[uj * nx + vi] || !free[vj * nx + ui])) continue;
        const nd = dist[u] + (di && dj ? 1.414 : 1), h = Math.hypot(vi - g % nx, vj - Math.floor(g / nx)); if (nd < dist[v]) { dist[v] = nd; from[v] = u; heap.push([nd + h, v]); } } }
    if (from[g] < 0 && g !== s) return null; const pts = []; for (let u = g; u >= 0; u = from[u]) { pts.unshift([x0 + (u % nx) * C, n0 + Math.floor(u / nx) * C]); if (u === s) break; }
    return pts;
  }
  const pull = (pts) => { const out = [pts[0]]; let i = 0; while (i < pts.length - 1) { let j = pts.length - 1; while (j > i + 1 && !clear(pts[i], pts[j])) j--; out.push(pts[j]); i = j; } return out; };
  const planStats = { straight: 0, graph: 0, grid: 0, failed: [] };
  function plan(a, b, id) {
    if (clear(a, b)) { planStats.straight++; return [b]; }
    const near = (p, toward) => [...G.values()].map((nd) => [nd, Math.hypot(nd.p[0] - p[0], nd.p[1] - p[1])]).filter(([, d]) => d < 30).sort((x, y) => x[1] - y[1]).slice(0, 8).filter(([nd]) => toward ? clear(nd.p, p) : clear(p, nd.p));
    const gp = G.size ? astar(near(a, false), near(b, true)) : null;
    if (gp) { planStats.graph++; return pull([a, ...gp, b]).slice(1); }
    const grid = gridPath(a, b); if (grid) { planStats.grid++; return pull([a, ...grid.slice(1, -1), b]).slice(1); }
    planStats.failed.push({ id, from: a, to: b }); return [b];
  }

  // tinted outfit materials, shared per (material, tint)
  const tinted = new Map();
  // outfit tint per person; hair: the source texture is a neutral grey meant to be coloured, so every NPC gets a hair colour (dark by default, grey for elders)
  const HAIR = ['#1b1511', '#2a1f17', '#3b2b1f', '#141210', '#47362a', '#24201c'];
  const tintOne = (m, hex) => { const k = m.uuid + hex; if (!tinted.has(k)) { const c = m.clone(); c.color = new T.Color(hex); c.name = m.name + '_' + hex; tinted.set(k, c); } return tinted.get(k); };
  const tint = (m, s, i) => /Hair/.test(m.name) ? tintOne(m, s.hair || HAIR[i % HAIR.length]) : (s.tint && /Peasant|Ranger/.test(m.name) ? tintOne(m, s.tint) : m);

  // blob contact shadows (one instanced mesh, as the wildlife does)
  const blobTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new T.CanvasTexture(cv); })();
  const blobs = new T.InstancedMesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), specs.length);
  blobs.name = 'NPC_BLOBS'; blobs.frustumCulled = false; blobs.renderOrder = 1; group.add(blobs); const bo = new T.Object3D();

  const LOOPLESS = new Set();                                                           // every clip loops; stops are timed
  const npcs = specs.map((s, i) => {
    const proto = protos[s.variant] || protos.m_peasant_a;
    const model = T.cloneSkeleton(proto); model.position.set(0, 0, 0); model.scale.setScalar((s.h || 1.7) / protoH[s.variant in protos ? s.variant : 'm_peasant_a']);
    const meshes = [], lod1 = []; model.traverse((o) => { if (o.isMesh) { o.material = Array.isArray(o.material) ? o.material.map((m) => tint(m, s, i)) : tint(o.material, s, i); o.receiveShadow = false; if (o.name.includes('_lod1') || (o.parent && o.parent.name.includes('_lod1'))) {   // multi-material meshes load as a group + suffixed children
 o.castShadow = false; o.visible = false; lod1.push(o); } else { o.castShadow = true; meshes.push(o); } } });
    const root = new T.Group(); root.name = 'NPC:' + s.id; root.add(model); group.add(root);
    const steps = s.steps.map((st) => Array.isArray(st) ? { at: st, pass: true } : { ...st });
    for (const st of steps) { const [fx, fz] = findFree(st.at[0], st.at[1], s.id); st.at = [fx, -fz]; }   // every stop on free ground
    const legs = steps.map((st, k) => steps.length > 1 ? plan(st.at, steps[(k + 1) % steps.length].at, s.id) : [st.at]);
    const [x, z] = [steps[0].at[0], -steps[0].at[1]];
    const npc = { spec: s, i, root, model, meshes, lod1, lod: 0, mixer: new T.AnimationMixer(model), actions: {}, cur: null, steps, legs, leg: 0, step: 0, mode: 'act', timer: 0.5 + Math.random() * 2, pos: new T.Vector3(x, H(x, z), z),
      yaw: 0, wantYaw: 0, stuck: 0, tier: 0, acc: 0, frame: i % 4, line: 0, talk: 0, obs: { src: 'NPC:' + s.id, group: 'npc', x, z, w: 0.5, d: 0.5, h: 1.8 } };
    const first = steps[0]; if (first.face) npc.yaw = npc.wantYaw = Math.atan2(first.face[0] - x, -first.face[1] - z);
    root.position.copy(npc.pos); root.rotation.y = npc.yaw;
    play(npc, first.clip || 'Idle_Loop', 0);
    npc.mixer.update(Math.random() * 3);                                                 // desynchronise idles
    P.obstacles.push(npc.obs); return npc;
  });
  if (P.camOff) P.camOff.add('npc'); if (P.refreshObstacles) P.refreshObstacles();

  function play(n, name, fade = 0.3) {
    if (n.cur === name || !clips.has(name)) return;
    let a = n.actions[name]; if (!a) { a = n.actions[name] = n.mixer.clipAction(clips.get(name)); if (LOOPLESS.has(name)) { a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true; } }
    a.reset().setEffectiveWeight(1).play(); if (n.cur && n.actions[n.cur]) n.actions[n.cur].crossFadeTo(a, fade, false); n.cur = name;
  }
  const rnd = (d) => d ? d[0] + Math.random() * (d[1] - d[0]) : 3;
  const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
  // the vendored three build has no Frustum / Sphere: project the body centre instead (generous margins)
  const pv = new T.Vector3(); let camNow = null;
  const onScreen = (n) => { if (!camNow) return true; pv.set(n.pos.x, n.pos.y + 0.9, n.pos.z).project(camNow); return pv.z < 1 && Math.abs(pv.x) < 1.25 && Math.abs(pv.y) < 1.25; };

  function advance(n) { n.leg = 0; n.mode = 'walk'; n.stuck = 0; n.from = n.step; n.step = (n.step + 1) % n.steps.length; }
  function arrive(n, st) {
    if (st.pass) { advance(n); return; }
    n.mode = 'act'; n.timer = rnd(st.dur); if (st.face) n.wantYaw = Math.atan2(st.face[0] - n.pos.x, -st.face[1] - n.pos.z); play(n, st.clip || 'Idle_Loop');
  }
  const player = P.character.root.position;
  const PR = 0.4, PRAD = 0.22;                                                       // steering probe: shorter and slimmer than the planner's 0.26 m clearance, so planned paths stay walkable
  const stats = { people: npcs.length, visible: 0, animated: 0, shadows: 0, ms: 0, updates: 0, skippedSteps: 0, snapped: 0, loadMs: 0, stuckLog: [] };
  let lastT = null, frameNo = 0;
  const NEAR = Number(params.get('npcnear') || 20), FAR = Number(params.get('npcfar') || 60);   // full mesh + shadow < NEAR m, LOD1 < FAR m, hidden beyond
  // Q2 measured options (docs/planning/merchant-citadel/q2-quest-engine/README.md): real shadows only within SHADOW m, blob shadow beyond (default 10 m,
  // ?npcshadow=20 = the Q1 townsfolk build); ?npcoffscreen=1 animates people off screen every 4th frame (opt-in: it changes their step timing)
  const SHADOW = Number(params.get('npcshadow') || 10), OFFSCREEN_THROTTLE = params.get('npcoffscreen') === '1';

  function think(n, dt) {
    const st = n.steps[n.step];
    if (n.talk > 0) { n.talk -= dt; n.wantYaw = Math.atan2(player.x - n.pos.x, player.z - n.pos.z); if (n.talk <= 0) { if (n.mode === 'act') play(n, st.clip || 'Idle_Loop'); else play(n, st.walk || n.spec.walk || 'Walk_Loop'); } return; }
    if (n.mode === 'act') {
      // make way: if the player keeps pressing against a standing NPC for 0.4 s, it steps aside (and lets the player through while it does)
      const px = n.pos.x - player.x, pz = n.pos.z - player.z, pd = Math.hypot(px, pz);
      n.press = pd < 1.0 ? (n.press || 0) + dt : Math.max(0, (n.press || 0) - dt);
      if (n.press > 0.4) {
        const ax = px / (pd || 1), az = pz / (pd || 1); let moved = false;
        for (const a of [0, 0.9, -0.9, 1.6, -1.6]) { const c = Math.cos(a), s2 = Math.sin(a), x2 = ax * c - az * s2, z2 = ax * s2 + az * c, st2 = 1.3 * dt;
          if (!blocked(n.pos.x + x2 * (st2 + 0.25), n.pos.z + z2 * (st2 + 0.25), PRAD)) { n.pos.x += x2 * st2; n.pos.z += z2 * st2; n.wantYaw = Math.atan2(x2, z2); moved = true; break; } }
        n.yield = 1.2; if (moved) { play(n, 'Walk_Loop', 0.15); n.pos.y = H(n.pos.x, n.pos.z); }
      } else if (n.yield > 0) { n.yield -= dt; if (n.yield <= 0) { const st0 = n.steps[n.step]; play(n, st0.clip || 'Idle_Loop'); if (st0.face) n.wantYaw = Math.atan2(st0.face[0] - n.pos.x, -st0.face[1] - n.pos.z); } }
      n.timer -= dt; if (n.timer <= 0 && !(n.yield > 0)) advance(n); return;
    }
    // walk toward the current step
    const leg = n.legs[n.from ?? n.step] || [st.at], wp = leg[Math.min(n.leg, leg.length - 1)], last = n.leg >= leg.length - 1;
    const tx = wp[0], tz = -wp[1]; let dx = tx - n.pos.x, dz = tz - n.pos.z; const dist = Math.hypot(dx, dz);
    if (dist < (last ? 0.35 : 0.6)) { if (last) arrive(n, st); else n.leg++; return; }
    play(n, st.walk || n.spec.walk || 'Walk_Loop');
    dx /= dist; dz /= dist;
    for (const o of npcs) { if (o === n || o.tier > 1) continue; const ox = n.pos.x - o.pos.x, oz = n.pos.z - o.pos.z, d = Math.hypot(ox, oz); if (d > 0.001 && d < 0.95) { dx += ox / d * (0.95 - d) * 2.4; dz += oz / d * (0.95 - d) * 2.4; } }
    const px = n.pos.x - player.x, pz = n.pos.z - player.z, pd = Math.hypot(px, pz);
    let speed = n.spec.speed || 1.15;
    if (pd < 1.6) { dx += px / pd * (1.6 - pd) * 2.0; dz += pz / pd * (1.6 - pd) * 2.0; speed *= 0.55; }
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const step = Math.min(speed * dt, dist);
    let mx = dx, mz = dz, ok = !blocked(n.pos.x + dx * PR, n.pos.z + dz * PR, PRAD);
    if (!ok) for (const a of [0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) { const c = Math.cos(a), s = Math.sin(a), x2 = dx * c - dz * s, z2 = dx * s + dz * c; if (!blocked(n.pos.x + x2 * PR, n.pos.z + z2 * PR, PRAD)) { mx = x2; mz = z2; ok = true; break; } }
    if (ok && !blocked(n.pos.x + mx * step, n.pos.z + mz * step, PRAD)) { n.pos.x += mx * step; n.pos.z += mz * step; n.stuck = Math.max(0, n.stuck - dt); n.wantYaw = Math.atan2(mx, mz); }
    else n.stuck += dt;
    if (n.stuck > 2.5) {                                                                // recovery: never visibly teleport
      stats.stuckLog.push({ id: n.spec.id, at: [+n.pos.x.toFixed(1), +(-n.pos.z).toFixed(1)], target: st.at, action: !onScreen(n) || n.tier >= 2 ? 'snap' : 'skip' }); if (stats.stuckLog.length > 50) stats.stuckLog.shift();
      if (!onScreen(n) || n.tier >= 2) { n.pos.x = tx; n.pos.z = tz; stats.snapped++; if (last) arrive(n, st); else n.leg++; } else { stats.skippedSteps++; n.pos.x = n.pos.x; if (!last) n.leg++; else advance(n); }
      n.stuck = 0;
    }
    n.pos.y = H(n.pos.x, n.pos.z);
  }

  function update(t, camera) {
    const c0 = performance.now(); const dt = lastT == null ? 0 : Math.min(0.1, Math.max(0, t - lastT)); lastT = t; frameNo++;
    if (camera) camNow = camera;
    let vis = 0, anim = 0, sh = 0;
    for (const n of npcs) {
      const d = Math.hypot(n.pos.x - player.x, n.pos.z - player.z);
      n.tier = d < NEAR ? 0 : d < FAR ? 1 : d < 120 ? 2 : 3;
      n.acc += dt;
      const every = OFFSCREEN_THROTTLE && n.tier < 2 && camNow && !onScreen(n) ? 4 : [1, 2, 4, 8][n.tier];
      if ((frameNo + n.frame) % every === 0 && n.acc > 0) {
        if (dt > 0) think(n, n.acc);
        n.yaw += Math.max(-1, Math.min(1, wrap(n.wantYaw - n.yaw) * 0.25 * every));
        n.root.position.copy(n.pos); n.root.rotation.y = n.yaw;
        if (n.tier < 2 && dt > 0) { n.mixer.update(n.acc); anim++; }
        n.acc = 0;
      }
      // only people standing at a stop block the player; walkers yield (they slow and step aside) instead of becoming moving walls
      if ((n.mode === 'act' && !(n.yield > 0)) || n.talk > 0) { n.obs.x = n.pos.x; n.obs.z = n.pos.z; } else { n.obs.x = 1e6; n.obs.z = 1e6; }
      const visible = n.tier < 2; if (n.root.visible !== visible) n.root.visible = visible; if (visible) vis++;
      const lod = n.tier === 0 ? 0 : 1; if (n.lod !== lod && n.lod1.length) { n.lod = lod; n.meshes.forEach((m) => { m.visible = lod === 0; }); n.lod1.forEach((m) => { m.visible = lod === 1; }); }
      const cast = n.tier === 0 && d < SHADOW; if (n.meshes[0] && n.meshes[0].castShadow !== cast) n.meshes.forEach((m) => { m.castShadow = cast; }); if (cast) sh++;
      if (visible) { bo.position.set(n.pos.x, n.pos.y + 0.03, n.pos.z); bo.rotation.set(-Math.PI / 2, 0, 0); bo.scale.set(0.75, 0.75, 1); } else bo.scale.set(0, 0, 0);
      bo.updateMatrix(); blobs.setMatrixAt(n.i, bo.matrix);
    }
    blobs.instanceMatrix.needsUpdate = true;
    Object.assign(stats, { visible: vis, animated: anim, shadows: sh }); stats.ms += performance.now() - c0; stats.updates++;
    ui(camera);
  }
  const tick = isl.tick.bind(isl); isl.tick = (t, camera) => { tick(t, camera); update(t, camera); };
  // scripted tests advance the world with P.stepSim() and often never render: run the townsfolk there too (same sim clock, so no double step)


  // ------------------------------------------------------------------ talk prompt and speech bubble (DOM)
  const css = 'position:fixed;z-index:20;pointer-events:none;transform:translate(-50%,-100%);font:14px/1.35 Georgia,serif;';
  const prompt = document.createElement('div'); prompt.style.cssText = css + 'display:none;color:#fff;background:rgba(24,18,12,.72);border:1px solid rgba(240,220,180,.3);border-radius:16px;padding:4px 12px 4px 4px;white-space:nowrap;font-family:-apple-system,sans-serif;';
  const bubble = document.createElement('div'); bubble.style.cssText = css + 'display:none;max-width:300px;color:#22170e;background:#f8efdb;border:2px solid #b99d6c;border-radius:12px;padding:8px 12px;box-shadow:0 6px 18px rgba(0,0,0,.3);';
  P.uiRoot.append(prompt, bubble);
  let focus = null, speaking = null, uiAcc = 0; const v3 = new T.Vector3(), fwd = new T.Vector3();
  const project = (n, el, lift) => { v3.set(n.pos.x, n.pos.y + (n.spec.h || 1.7) + lift, n.pos.z).project(P.camera); if (v3.z > 1) { el.style.display = 'none'; return; } const r = P.renderer.domElement.getBoundingClientRect(); el.style.left = (r.left + (v3.x + 1) / 2 * r.width) + 'px'; el.style.top = (r.top + (1 - v3.y) / 2 * r.height) + 'px'; };
  let external = false;                                                                   // Q2: the quest system's interaction controller owns the prompt and the E key (rpg/interact.js)
  function ui(camera) {
    if (!camera) return;
    if (external) { prompt.style.display = 'none'; focus = null; if (speaking) { if (speaking.talk <= 0 || Math.hypot(speaking.pos.x - player.x, speaking.pos.z - player.z) > 5) { speaking = null; bubble.style.display = 'none'; } else { bubble.style.display = 'block'; project(speaking, bubble, 0.45); } } return; }
    if (++uiAcc % 3 === 0) {
      camera.getWorldDirection(fwd); let best = null, bd = 2.6;
      for (const n of npcs) { if (n.tier) continue; const dx = n.pos.x - player.x, dz = n.pos.z - player.z, d = Math.hypot(dx, dz); if (d < bd && (dx * fwd.x + dz * fwd.z) / (d || 1) > 0.2) { best = n; bd = d; } }
      focus = best;
      if (focus && focus !== speaking) { prompt.innerHTML = `<kbd style="display:inline-grid;place-items:center;min-width:24px;height:24px;border-radius:6px;background:#f6ecd6;color:#22170e;font:700 12px -apple-system,sans-serif;margin-right:8px">E</kbd>Talk · <b>${focus.spec.name}</b> <span style="opacity:.8">${focus.spec.role}</span>`; prompt.style.display = 'block'; }
      else prompt.style.display = 'none';
    }
    if (focus && prompt.style.display === 'block') project(focus, prompt, 0.35);
    if (speaking) { if (speaking.talk <= 0 || Math.hypot(speaking.pos.x - player.x, speaking.pos.z - player.z) > 5) { speaking = null; bubble.style.display = 'none'; } else { bubble.style.display = 'block'; project(speaking, bubble, 0.45); } }
  }
  function talk(n) {
    if (!n) return; const lines = n.spec.lines || ['…']; const line = lines[n.line++ % lines.length];
    bubble.innerHTML = `<div style="font-weight:700">${n.spec.name} <span style="font-weight:400;font-size:12px;color:#7a5a2f">${n.spec.role}</span></div><div>“${line}”</div>`;
    n.talk = 4.5; speaking = n; play(n, line.endsWith('?') ? 'Idle_Talking_Loop' : (n.line % 2 ? 'Idle_Talking_Loop' : 'Yes'));
  }

  // Q2 hooks: hold(n, true) keeps a person standing and facing the player for a whole conversation (quest dialogue), hold(n, false) lets them
  // resume their routine after a short pause; their routine position and quest state are never reset (state lives in the quest engine).
  function hold(n, on) { if (on) { n.talk = 1e9; n.stuck = 0; if (n.mode === 'walk') play(n, 'Idle_Loop', 0.25); } else { n.talk = 1.2; if (speaking === n) { speaking = null; bubble.style.display = 'none'; } } }

  stats.loadMs = Math.round(performance.now() - t0);
  if (params.get('npcdebug') === '1') console.log('[npc] placement nudges', nudges);
  return { npcs, stats, nudges, planStats, graphNodes: G.size, group, talk, hold, play, plan: (a, b) => plan(a, b, 'tool'), clips: [...clips.keys()], variants: Object.keys(protos), setExternal(v) { external = !!v; } };
}
