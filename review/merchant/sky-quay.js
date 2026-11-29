// Merchant Citadel P3-B batch 6 + P3-C: Sky Quay district ("Working Prow Harbour"), preview-side and additive. `?quay=b5` keeps the batch 5 quay (p2a.js);
// `?p3c=0` loads the batch 6 district exactly as delivered (GLB, data, step shadow switch, no ground layer, no cloth sway, no quay planting).
// Source: docs/planning/merchant-citadel/p3c/blender/p3c_build.py -> models/merchant-citadel-p3c-skyquay.glb + data/sky-quay-p3c.json
//         (batch 6: p3b-batch6/blender/p3b6_build.py -> models/merchant-citadel-p3b6-skyquay.glb + data/sky-quay.json).
//   * The GLB carries no images. Every material named like a town-kit material is replaced by the kit's loaded, colour-graded material of the same
//     name (no added texture memory, shared shader programs). Unknown names keep the GLB's flat colour.
//   * P3-C ground (SQ_GROUND): flush overlays with wear / ruts / stains in the vertex colour; they use clones of the kit materials with vertex colours
//     on and a polygon offset (no z-fighting with the terrain paving 2-4 cm below), receive but do not cast shadows, and have no collision.
//   * P3-C cloth: banner and flag vertices carry a sway weight (colour alpha in the GLB, moved to a `sway` attribute here); one shared vertex-shader
//     term moves them (the shadow keeps the rest pose). `?qsway=0` turns it off.
//   * Collision: one proxy per building, crane, cluster of goods, lamp, bollard, bench and rail segment, all matching visible geometry (unchanged in P3-C).
//   * Life: crane slew, hook sway, treadwheel, barge bob (batch 6). P3-C: a few grass and fern tufts at the rim and building feet (instances of the
//     island's own flora prototypes, so they share its wind shader); `?qplants=0` turns them off.
//   * Shadows: batch 6 switched the sun's shadow box between the town and the quay at n -24 / -20 (a visible step on the ramp). P3-C blends the box
//     continuously between the two over the ramp (n -18 .. -34); `?qshadow=step` restores the batch 6 switch, `?qshadow=0` keeps the town box.
export async function installSkyQuay(T, P, { params, io } = {}) {
  const isl = P.isl, t0 = performance.now(), P3C = params.get('p3c') !== '0';
  const glbPath = params.get('quayglb') || (P3C ? 'models/merchant-citadel-p3c-skyquay.glb' : 'models/merchant-citadel-p3b6-skyquay.glb');
  const [data, gltf] = await Promise.all([io.fetch(P3C ? 'data/sky-quay-p3c.json' : 'data/sky-quay.json').then((r) => r.json()), io.glb(glbPath)]);
  if (params.get('dequant') === '1' || /quant/.test(glbPath)) { const { dequantizeKit } = await import('./loader.js'); if (params.get('dequant') === '1') dequantizeKit(T, gltf.scene); }
  const report = { p3c: P3C, glb: glbPath, loadMs: 0, hiddenProps: 0, removedProxies: 0, addedProxies: 0, matShared: 0, matCloned: 0, matOwn: [], perchesMoved: 0, homesMoved: 0, lodFar: Number(params.get('qlod') ?? 120), propsHidden: false, swayMeshes: 0, plants: 0 };

  // ---------------------------------------------------------------- materials: share the town kit's materials by name
  const base = (n) => n.replace(/\.\d{3}$/, ''), ALIAS = { MI_Banner: 'MI_Banner@cream' };   // the stall cart's plain cloth: the kit only holds the tinted cloth variants
  const kit = new Map();
  for (const root of [P.world, ...P.scene.children.filter((c) => /^MERGED_/.test(c.name))]) root && root.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { const k = base(m.name); const e = kit.get(k) || {}; e[m.vertexColors ? 'vc' : 'plain'] ||= m; kit.set(k, e); } });
  const group = gltf.scene; group.name = 'SKY_QUAY'; const nodes = {};
  const swayT = { value: 0 }, SWAY = P3C && params.get('qsway') !== '0', clones = new Map();
  const vcClone = (m, tag, setup) => { const k = m.uuid + tag; if (!clones.has(k)) { const c = m.clone(); c.name = m.name; delete c.userData.p2aPatched; c.vertexColors = true; setup && setup(c); clones.set(k, c); report.matCloned++; } return clones.get(k); };
  const swayCompile = function sqSway(shader) {
    shader.uniforms.uSqT = swayT;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'attribute float sway;\nuniform float uSqT;\n#include <common>').replace('#include <begin_vertex>', `#include <begin_vertex>
{ float w = sway * sway; if (w > 0.0) { vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz; float ph = wp.x * 0.31 + wp.z * 0.27;
  float gust = 0.65 + 0.35 * sin(uSqT * 0.37 + ph * 0.2) * sin(uSqT * 0.23 + 1.3);
  float f = sin(uSqT * 2.3 + ph + position.y * 1.7) * 0.6 + sin(uSqT * 3.7 + ph * 1.3 + position.x) * 0.4;
  transformed += vec3(0.8, 0.12 * f, 0.45) * f * w * 0.2 * gust; } }`);
  };
  group.traverse((o) => {
    if (o.name && /^SQ_/.test(o.name) && !nodes[o.name]) nodes[o.name] = o;
    if (!o.isMesh) return; const node = o.parent && /^SQ_/.test(o.parent.name) ? o.parent.name : o.name; nodes[node] ||= o;
    const g = o.geometry; if (!g.attributes.aoBaked) g.setAttribute('aoBaked', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
    let hasSway = false;
    if (P3C && g.attributes.color && g.attributes.color.itemSize === 4) {   // P3-C: colour alpha = 1 - sway weight -> `sway` attribute, rgb colour
      const c = g.attributes.color, n = c.count, rgb = new Float32Array(n * 3), sw = new Float32Array(n);
      for (let i = 0; i < n; i++) { rgb[i * 3] = c.getX(i); rgb[i * 3 + 1] = c.getY(i); rgb[i * 3 + 2] = c.getZ(i); sw[i] = 1 - c.getW(i); if (sw[i] > 0.01) hasSway = true; }
      g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3)); if (hasSway) g.setAttribute('sway', new T.Float32BufferAttribute(sw, 1));
    }
    const ground = node === 'SQ_GROUND', needVc = P3C && (ground || node === 'SQ_BARGE');
    o.material = [].concat(o.material).map((m) => { const e = kit.get(ALIAS[base(m.name)] || base(m.name));
      let out;
      if (e) { report.matShared++; m.dispose(); out = e.vc || e.plain; }
      else { if (!report.matOwn.includes(m.name)) report.matOwn.push(m.name); m.vertexColors = !!g.attributes.color; m.roughness = Math.max(m.roughness, 0.8); m.metalness = Math.min(m.metalness, 0.4); out = m; }
      if (ground) out = vcClone(out, ':ground', (c) => { c.polygonOffset = true; c.polygonOffsetFactor = -1; c.polygonOffsetUnits = -2; });
      else if (needVc && !out.vertexColors) out = vcClone(out, ':vc');
      if (hasSway && SWAY) { out = vcClone(out, ':sway', (c) => { c.userData.extraCompile = swayCompile; }); report.swayMeshes++; }
      return out; });
    if (o.material.length === 1) o.material = o.material[0];
    o.castShadow = !ground; o.receiveShadow = true;
  });
  // far detail tier for the architecture (measured at the Counting Crag view, ~150 m: the small-detail primitives - metalwork, signs, ropes, banners, glass, cloth -
  // cost ~2 ms of frame time there while the large surfaces cost ~0.2 ms). Beyond ?qdetail= metres (default 110) only walls, roofs, timber, stone, paving and decks draw.
  const DFAR = Number(params.get('qdetail') ?? 110), BIG = /^(MI_RoundTiles|MI_Plaster|MI_UnevenBrick|MI_WoodTrim|MI_RockTrim|MI_Brick|TMP_interior|CUS_SQ_)/;
  const detail = []; group.traverse((o) => { if (o.isMesh && o.parent && o.parent.name === 'SQ_ARCH' && !BIG.test([].concat(o.material)[0].name)) detail.push(o); });
  // P3-C: the ground layer's fine wear only matters near the quay; beyond ?qground= metres (default 170) the terrain paving below stands in for it
  const groundNode = group.getObjectByName('SQ_GROUND'), GFAR = Number(params.get('qground') ?? 170);
  report.detailMeshes = detail.length; report.detailHidden = false; report.groundHidden = false;
  const node = (k) => group.getObjectByName(k);
  // P3-C: shed roof cutaway. The open cargo shed only blocks at its posts, so under it the follow camera sits above the roof and the tiles hide the
  // player (camera composition, not collision). While the player stands under the roof and the camera is above the eaves, the roof fades to
  // ?qcut= opacity (default 0.22) over ~0.25 s and back; its shadow stays. `?qcut=1` (or ?p3c=0) keeps it opaque.
  const shedRoof = node('SQ_SHED_ROOF'), CUT = Number(params.get('qcut') ?? 0.22), cut = { alpha: 1, mats: [], on: false, frames: 0 };
  if (P3C && shedRoof && CUT < 1) shedRoof.traverse((o) => { if (!o.isMesh) return; o.material = [].concat(o.material).map((m) => { const c = vcClone(m, ':cut', (c) => { c.vertexColors = m.vertexColors; }); if (!cut.mats.includes(c)) cut.mats.push(c); return c; }); if (o.material.length === 1) o.material = o.material[0]; });
  let lastWall = performance.now();
  const slew = node('SQ_CRANE_SLEW'), hook = node('SQ_CRANE_HOOK'), wheel = node('SQ_WHEEL'), barge = node('SQ_BARGE'), props = node('SQ_PROPS');
  P.scene.add(group); P.patchScene();                                   // AO-capable, tone-mapped programs like every other material in the preview

  // ---------------------------------------------------------------- hide the batch 1 quay dressing and its proxies
  const NB = data.hide_island_props.n_below, counters = {}, Z = new (new T.Object3D().matrix.constructor)().makeScale(0, 0, 0);   // the vendored build exports no Matrix4
  for (const p of isl.inst.quay_props) { const i = (counters[p.proto] = (counters[p.proto] ?? -1) + 1); if (p.n >= NB) continue; const im = isl.instanced[p.proto]; if (im) { im.setMatrixAt(i, Z); im.instanceMatrix.needsUpdate = true; report.hiddenProps++; } }
  for (const im of Object.values(isl.instanced)) im.computeBoundingSphere && im.computeBoundingSphere();
  const drop = (arr) => { for (let i = arr.length - 1; i >= 0; i--) { const o = arr[i]; if (o.src && /^P3B:(crate_stack|barrel|crane|bollard|beacon|lamp|sack)$/.test(o.src) && -o.z < NB) { arr.splice(i, 1); if (arr === P.walkObs) report.removedProxies++; } } };
  drop(P.walkObs); if (isl.obstacles !== P.walkObs) drop(isl.obstacles);

  // ---------------------------------------------------------------- new proxies
  const lowTop = Number(params?.get('lowprops') ?? 1.25);
  const proxies = data.obstacles.map((o) => { const q = { src: o.src, group: o.group, x: o.x, z: -o.n, w: o.w, d: o.d, h: o.h };
    // Q3-B camera-box fix (owner-approved 2026-11-26): the data heights are deck-relative, the camera test expects world heights with a floor (minY).
    // Without this the camera saw nothing in the lowest 2.8 m of every quay building (deck at -3.02 m) and could end inside the Bonded Store.
    // Walk collision is 2D (ignores h and minY), so only the camera changes. `?sqcam=0` restores the old boxes.
    // Low floor props (rails, bollards: top <= ?lowprops, 1.25 m) stay as they were, so the batch 4 rule that hides them from the camera still applies.
    if (params?.get('sqcam') !== '0' && !(o.group === 'prop' && o.h <= lowTop)) { const g = P.heightAt(o.x, -o.n); q.minY = g - 0.2; q.h = g + o.h; }
    if (o.rot) { const c = Math.abs(Math.cos(o.rot)), s = Math.abs(Math.sin(o.rot)); q.oriented = { rotation: o.rot, w: o.w, d: o.d }; q.w = o.w * c + o.d * s; q.d = o.w * s + o.d * c; } return q; });
  P.walkObs.push(...proxies); if (isl.obstacles !== P.walkObs) isl.obstacles.push(...proxies); report.addedProxies = proxies.length; P.refreshObstacles();

  // ---------------------------------------------------------------- wildlife: perches on removed props move to new ones; dog homes leave the cargo blocks
  const W = P.wild, ff = (x, z) => P.walkObs.some((o) => !o.cameraOnly && (o.oriented ? false : Math.abs(x - o.x) < o.w / 2 + 0.6 && Math.abs(z - o.z) < o.d / 2 + 0.6));
  if (W && W.agents) {
    const Z0 = -3.02, cr = data.crane, pv = data.pivots;
    const remap = [[[5.0, -73.6], [5.0, -70.0, Z0 + 15.6 + 4.36]], [[34.5, -47.0], [cr.x, cr.n, pv.CRANE_SLEW[2] + 2.47]],
      [[-9.2, -56.0], [-3.4, -60.4, Z0 + 3.45]], [[9.2, -56.0], [13.4, -60.4, Z0 + 3.45]], [[-9.2, -39.5], [-3.4, -43.6, Z0 + 3.45]], [[9.2, -39.5], [13.4, -43.6, Z0 + 3.45]]];
    const seen = new Set();
    for (const a of W.agents) for (const p of [a.perch, ...(a.perchList || [])]) { if (!p || seen.has(p)) continue; seen.add(p); const r = remap.find(([[x, n]]) => Math.abs(p.x - x) < 0.6 && Math.abs(-p.z - n) < 0.6); if (r) { p.x = r[1][0]; p.z = -r[1][1]; p.y = r[1][2]; report.perchesMoved++; } }
    for (const a of W.agents) if (a.perch && seen.has(a.perch)) { a.pos.set(a.perch.x, a.perch.y, a.perch.z); if (a.home) { a.home.x = a.perch.x; a.home.z = a.perch.z; } }
    const free = [[23.6, -40.6], [22.9, -54.4], [14.0, -40.0]];
    for (const a of W.agents) if (a.group === 'ground' && a.home && -a.home.z < -27 && ff(a.home.x, a.home.z)) { const [x, n] = free[report.homesMoved % free.length]; a.home.x = x; a.home.z = -n; if (ff(a.pos.x, a.pos.z)) a.pos.set(x, P.heightAt(x, -n), -n); report.homesMoved++; }
  }

  // ---------------------------------------------------------------- P3-C: grass and fern tufts at the rim and the building feet (island flora prototypes)
  if (P3C && params.get('qplants') !== '0') {
    const protos = {}; P.scene.traverse((o) => { if (o.isInstancedMesh && /^FL_/.test(o.name) && /L0$/.test(o.name)) { const k = /Fern/.test(o.name) ? 'fern' : /Grass/.test(o.name) ? 'grass' : null; if (k) (protos[k] ||= []).push(o); } });
    const spots = { grass: [], fern: [] }, rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    for (const r of data.rails) { if (r.x > 14 && r.n > -64) continue;                        // west rim, prow and south-east corner only (the cargo edge stays clear)
      if (rnd() < 0.45) continue; const cx = 5, cn = -52, dx = cx - r.x, dn = cn - r.n, l = Math.hypot(dx, dn), k = 0.45 + 0.25 * rnd();
      spots[rnd() < 0.7 ? 'grass' : 'fern'].push([r.x + dx / l * k + (rnd() - 0.5) * 0.8, r.n + dn / l * k + (rnd() - 0.5) * 0.8, 0.55 + 0.4 * rnd()]); }
    for (const [x, n] of [[-18.3, -36.3], [-9.8, -36.3], [-18.9, -42.6], [-18.9, -57.4], [2.7, -72.3], [7.3, -72.3], [2.7, -67.7], [-10.4, -42.7], [-10.4, -57.3], [7.3, -67.7]])
      spots[rnd() < 0.55 ? 'fern' : 'grass'].push([x + (rnd() - 0.5) * 0.3, n + (rnd() - 0.5) * 0.3, 0.6 + 0.35 * rnd()]);
    const tmp = new T.Object3D(), pg = new T.Group(); pg.name = 'SQ_PLANTS';
    const per = new Map();                                                                     // each spot gets one prototype of its kind
    for (const [k, list] of Object.entries(spots)) { const ps = (protos[k] || []).slice(0, 3); if (ps.length) list.forEach((s, i) => { const src = ps[i % ps.length]; if (!per.has(src)) per.set(src, []); per.get(src).push(s); }); }
    for (const [src, list] of per) {
      const im = new T.InstancedMesh(src.geometry, src.material, list.length); im.name = 'SQ_PLANT_' + src.name;
      list.forEach(([x, n, s], i) => { tmp.position.set(x, P.heightAt(x, -n) - 0.03, -n); tmp.rotation.set(0, rnd() * 6.283, 0); tmp.scale.setScalar(s); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); });
      im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere(); pg.add(im); report.plants += list.length; }
    P.scene.add(pg); report.plantProtos = Object.fromEntries(Object.entries(protos).map(([k, v]) => [k, v.slice(0, 3).map((o) => o.name)]));
  }

  // ---------------------------------------------------------------- shadow box (town <-> quay)
  const { fitSunShadow } = await import('./loader.js');
  const sun = P.sun, townBox = P.worldBox.clone(), quayBox = new T.Box3(new T.Vector3(-26, -4, 8), new T.Vector3(46, 20, 84));   // three frame: x, y, z = -n (n -84 .. -8)
  const SH = params.get('qshadow') ?? (P3C ? 'blend' : 'step'), mixBox = townBox.clone();
  let shadowMode = 'town', shadowF = 0;
  const setShadowBox = (mode) => { if (mode === shadowMode) return; shadowMode = mode; fitSunShadow(T, sun, mode === 'quay' ? quayBox : townBox); report.shadowSwitches = (report.shadowSwitches || 0) + 1; };
  const setShadowBlend = (f) => { f = Math.round(Math.min(1, Math.max(0, f)) * 40) / 40; if (f === shadowF) return; shadowF = f;   // 40 steps over the ramp: the texel density drifts instead of jumping
    mixBox.min.lerpVectors(townBox.min, quayBox.min, f); mixBox.max.lerpVectors(townBox.max, quayBox.max, f); fitSunShadow(T, sun, mixBox); shadowMode = f === 0 ? 'town' : f === 1 ? 'quay' : 'blend'; report.shadowSwitches = (report.shadowSwitches || 0) + 1; };

  // ---------------------------------------------------------------- animation + distance tiers
  const slewP = slew ? slew.position.clone() : null, hookP = hook ? hook.position.clone() : null, bargeP = barge ? barge.position.clone() : null, r = hookP && slewP ? hookP.x - slewP.x : 0;
  props && (props.geometry || props.children[0]?.geometry)?.computeBoundingSphere?.();
  const pcen = new T.Vector3(8, -2, 52);
  let last = -1e9; const lastCam = new T.Vector3(1e9, 0, 0);   // wall-clock throttle (free cameras do not advance sim time) + re-check after 2 m of camera travel
  const crane = { th: 0, dth: 0 };                              // exposed for the ambient audio (crane creak follows the slew rate)
  function update(t, camera) {
    swayT.value = performance.now() / 1000;                       // cloth flutters on wall-clock time (also under free cameras)
    if (cut.mats.length && camera) { const now = performance.now(), dt = Math.min(0.1, (now - lastWall) / 1000); lastWall = now;
      const p = P.character && P.character.root ? P.character.root.position : null, under = !!p && p.x > 18.2 && p.x < 27.0 && -p.z > -62.9 && -p.z < -56.1 && camera.position.y > -0.3;
      const target = under ? CUT : 1, a = cut.alpha + (target - cut.alpha) * (1 - Math.exp(-dt / 0.25)); cut.alpha = Math.abs(a - target) < 0.004 ? target : a; cut.on = under; if (under) cut.frames++;
      const tr = cut.alpha < 0.999; for (const m of cut.mats) { m.opacity = cut.alpha; if (m.transparent !== tr) { m.transparent = tr; m.depthWrite = !tr; } } }
    if (slew) { const th = 0.38 * Math.sin(2 * Math.PI * t / 46) - 0.06; slew.rotation.y = th; crane.th = th; crane.dth = 0.38 * 2 * Math.PI / 46 * Math.cos(2 * Math.PI * t / 46);
      if (hook) { hook.position.set(slewP.x + r * Math.cos(th), hookP.y, slewP.z - r * Math.sin(th)); const dth = crane.dth;
        hook.rotation.set(0.035 * Math.sin(t * 1.3), th, 0.03 * Math.sin(t * 1.1 + 1) - dth * 1.4, 'YXZ'); }
      if (wheel) wheel.rotation.x = 2.2 * Math.sin(2 * Math.PI * t / 46); }
    if (barge) { barge.position.set(bargeP.x, bargeP.y + 0.08 * Math.sin(2 * Math.PI * t / 9), bargeP.z); barge.rotation.set(0.006 * Math.sin(2 * Math.PI * t / 13), 0, 0.01 * Math.sin(2 * Math.PI * t / 11)); }
    const now = performance.now(); if (camera && props && (now - last > 250 || camera.position.distanceToSquared(lastCam) > 4)) { last = now; lastCam.copy(camera.position); const dist = camera.position.distanceTo(pcen), far = dist > report.lodFar + 30; props.visible = !far; report.propsHidden = far;
      if (DFAR > 0) { const off = dist > DFAR + 30; if (off !== report.detailHidden) { for (const d of detail) d.visible = !off; report.detailHidden = off; } }
      if (groundNode) { const off = dist > GFAR; if (off !== report.groundHidden) { groundNode.visible = !off; report.groundHidden = off; } }
      const p = P.character && P.character.root ? P.character.root.position : camera.position;
      if (SH === 'step') { if (p.z > 24) setShadowBox('quay'); else if (p.z < 20) setShadowBox('town'); }
      else if (SH !== '0') { const u = Math.min(1, Math.max(0, (p.z - 18) / 16)); setShadowBlend(u * u * (3 - 2 * u)); } }
  }
  const tick = isl.tick.bind(isl); isl.tick = (t, camera) => { tick(t, camera); update(t, camera); };
  report.loadMs = Math.round(performance.now() - t0);
  report.triangles = data.triangles; report.nodes = Object.keys(nodes); report.shadowMethod = SH;
  return Object.assign(report, { data, group, update, proxies, setShadowBox, setShadowBlend, crane, cut, get shadowMode() { return shadowMode; }, get shadowF() { return shadowF; } });
}
