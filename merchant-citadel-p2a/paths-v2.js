// Merchant Citadel path network v2 (owner request 2026-11-25): runtime side of docs/planning/merchant-citadel/paths/source/paths_v2.py.
//   createKeepout(corridors)  -> keep(x, n, big) : false when a flora instance stands in a path corridor (plants: edge + 0.4 m, trees and boulders: edge + 1.4 m)
//   createPathDressing(...)   -> kerb stones along the Quay Road and small stones along tracks and footpaths (decorative, flat: no collision, like the P3-C quay ground)
// Both are only used with the v2 network (`?paths=v1` turns all of it off).
export function createKeepout(corridors) {
  const CELL = 4, grid = new Map(), key = (i, j) => i * 100003 + j;
  for (const c of corridors) for (const [x, n] of c.pts) { const k = key(Math.floor(x / CELL), Math.floor(n / CELL)); let b = grid.get(k); if (!b) grid.set(k, (b = [])); b.push(x, n, c.half); }
  return function keep(x, n, big = false) {
    const pad = big ? 1.4 : 0.4, i0 = Math.floor(x / CELL), j0 = Math.floor(n / CELL);
    for (let i = i0 - 2; i <= i0 + 2; i++) for (let j = j0 - 2; j <= j0 + 2; j++) { const b = grid.get(key(i, j)); if (!b) continue;
      for (let q = 0; q < b.length; q += 3) if (Math.hypot(x - b[q], n - b[q + 1]) - b[q + 2] <= pad) return false; }
    return true;
  };
}

import { buildSignBoards } from './path-signs.js';
// Vertex-clustering decimation: positions snapped to a div x div x div grid over the bounding box, clusters merge (attributes averaged), degenerate triangles are dropped.
function decimate(T, geo, div) {
  geo.computeBoundingBox(); const bb = geo.boundingBox, sz = [bb.max.x - bb.min.x || 1, bb.max.y - bb.min.y || 1, bb.max.z - bb.min.z || 1], P = geo.attributes.position, idx = geo.index, names = Object.keys(geo.attributes);
  const key = (i) => { const cx = Math.min(div - 1, Math.floor((P.getX(i) - bb.min.x) / sz[0] * div)), cy = Math.min(div - 1, Math.floor((P.getY(i) - bb.min.y) / sz[1] * div)), cz = Math.min(div - 1, Math.floor((P.getZ(i) - bb.min.z) / sz[2] * div)); return (cx * div + cy) * div + cz; };
  const cl = new Map(), map = new Int32Array(P.count); const acc = []; let nc = 0;
  for (let i = 0; i < P.count; i++) { const k = key(i); let c = cl.get(k); if (c === undefined) { c = nc++; cl.set(k, c); acc.push({ n: 0, v: {} }); } map[i] = c; const a = acc[c]; a.n++; for (const nm of names) { const at = geo.attributes[nm], sz2 = at.itemSize; const arr = a.v[nm] || (a.v[nm] = new Float64Array(sz2)); for (let j = 0; j < sz2; j++) arr[j] += at.array[i * sz2 + j]; } }
  const outIdx = [], tris = idx ? idx.count : P.count; for (let t = 0; t < tris; t += 3) { const a = map[idx ? idx.getX(t) : t], b = map[idx ? idx.getX(t + 1) : t + 1], c = map[idx ? idx.getX(t + 2) : t + 2]; if (a !== b && b !== c && a !== c) outIdx.push(a, b, c); }
  const g = new T.BufferGeometry(); for (const nm of names) { const at = geo.attributes[nm], sz2 = at.itemSize, arr = new Float32Array(nc * sz2); for (let c = 0; c < nc; c++) { const a = acc[c]; for (let j = 0; j < sz2; j++) arr[c * sz2 + j] = a.v[nm][j] / a.n; if (nm === 'normal') { const l = Math.hypot(arr[c * 3], arr[c * 3 + 1], arr[c * 3 + 2]) || 1; arr[c * 3] /= l; arr[c * 3 + 1] /= l; arr[c * 3 + 2] /= l; } } g.setAttribute(nm, new T.Float32BufferAttribute(arr, sz2)); }
  g.setIndex(outIdx); g.computeBoundingSphere(); return g;
}
export function createPathDressing(T, { group, data, flora, heightAt, r2 = true, signs = true, lod = true }) {
  const tmp = new T.Object3D(), out = { kerbs: 0, stones: 0, meshes: [] };
  const prim = (name) => { const n = flora.nodes['F_' + name + '_L0']; let m = null; if (n) { n.updateMatrixWorld(true); n.traverse((c) => { if (c.isMesh && !m) m = c; }); } return m; };
  // kerb stones: long dressed blocks (0.25 m wide, 0.14 m tall, 0.12 m showing), rock material of the flora kit, lighter and cooler than the setts
  const rockSrc = prim('Rock_Medium_1') || prim('RockPath_Round_Small_1');
  if (rockSrc && data.kerbs.length) {
    const mat = rockSrc.material.clone(); mat.color = new T.Color(0.86, 0.86, 0.84); delete mat.userData.extraCompile;
    const geo = new T.BoxGeometry(0.25, 0.14, 1); const im = new T.InstancedMesh(geo, mat, data.kerbs.length); const col = new T.Color();
    data.kerbs.forEach(([x, n, z, yaw, L], i) => { const y = Math.max(z, heightAt(x, n)); tmp.position.set(x, y + 0.02, -n); tmp.rotation.set(0, yaw, 0); tmp.scale.set(1, 1, L); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix);
      const v = 0.88 + 0.16 * ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1; im.setColorAt(i, col.setRGB(v, v, v * 0.98)); });
    im.name = 'PATHS_KERBS'; im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); out.meshes.push(im); out.kerbs = data.kerbs.length;
  }
  // edge stones: four small flora rocks, sunk a little into the ground. Final hardening: the two "round small" rocks carry ~1000 triangles each, and all 106
  // stones were one instanced mesh per kind whose bounding sphere covers the whole island (never culled): 64k triangles submitted from everywhere.
  // Now every kind has a full-detail mesh for the stones within NEAR m of the camera and a clustered-decimated mesh (about 10-15 % of the triangles) out to FAR m;
  // beyond FAR the stones are not drawn (a 0.3 m stone is under 5 px there). update(camera.position) rebuilds the three small instance lists (cheap, only when the camera moved 1.5 m).
  // ?stonelod=0 restores the single full-detail mesh per kind.
  const KINDS = ['RockPath_Round_Small_1', 'RockPath_Round_Small_2', 'Pebble_Round_1', 'Pebble_Square_1'];
  const NEAR = lod ? 16 : 1e9, FAR = lod ? 52 : 1e9, lodSets = []; out.lod = !!lod; out.stoneTris = { full: 0, near: 0, far: 0 };
  const tri = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  KINDS.forEach((nm, k) => { const src = prim(nm); const list = data.stones.filter((s) => s[0] === k); if (!src || !list.length) return;
    const mats = new Float32Array(list.length * 16), cen = new Float32Array(list.length * 3);
    list.forEach(([, x, n, z, yaw, s], i) => { tmp.position.set(x, Math.max(z, heightAt(x, n)) - 0.03 * s, -n); tmp.rotation.set(0, yaw, 0); tmp.scale.setScalar(s); tmp.updateMatrix(); tmp.matrix.toArray(mats, i * 16); cen[i * 3] = tmp.position.x; cen[i * 3 + 1] = tmp.position.y; cen[i * 3 + 2] = tmp.position.z; });
    const mk = (geo, suffix) => { const im = new T.InstancedMesh(geo, src.material, list.length); im.name = 'PATHS_STONES_' + nm + suffix; im.castShadow = false; im.receiveShadow = true; im.count = 0; group.add(im); out.meshes.push(im); return im; };
    out.stones += list.length; out.stoneTris.full += tri(src.geometry) * list.length;
    if (!lod) { const im = mk(src.geometry, ''); for (let i = 0; i < list.length; i++) im.setMatrixAt(i, tmp.matrix.fromArray(mats, i * 16)); im.count = list.length; im.computeBoundingSphere(); out.stoneTris.near += tri(src.geometry) * list.length; return; }
    const far = decimate(T, src.geometry, tri(src.geometry) > 400 ? 7 : 5);
    lodSets.push({ mats, cen, n: list.length, near: mk(src.geometry, '_near'), far: mk(far, '_far'), nearTri: tri(src.geometry), farTri: tri(far) }); });
  const lodState = { x: 1e9, y: 1e9, z: 1e9 }; out.lodStats = { near: 0, far: 0, nearTris: 0, farTris: 0 };
  out.update = (cam) => { if (out.signs && out.signs.fade) out.signs.fade(cam); if (!lodSets.length) return; const dx = cam.x - lodState.x, dy = cam.y - lodState.y, dz = cam.z - lodState.z; if (dx * dx + dy * dy + dz * dz < 2.25) return; lodState.x = cam.x; lodState.y = cam.y; lodState.z = cam.z;
    const st = out.lodStats; st.near = st.far = st.nearTris = st.farTris = 0;
    for (const L of lodSets) { let a = 0, b = 0;
      for (let i = 0; i < L.n; i++) { const ex = L.cen[i * 3] - cam.x, ey = L.cen[i * 3 + 1] - cam.y, ez = L.cen[i * 3 + 2] - cam.z, d2 = ex * ex + ey * ey + ez * ez;
        if (d2 < NEAR * NEAR) { L.near.instanceMatrix.array.set(L.mats.subarray(i * 16, i * 16 + 16), a * 16); a++; } else if (d2 < FAR * FAR) { L.far.instanceMatrix.array.set(L.mats.subarray(i * 16, i * 16 + 16), b * 16); b++; } }
      L.near.count = a; L.far.count = b; L.near.instanceMatrix.needsUpdate = true; L.far.instanceMatrix.needsUpdate = true;
      if (a) L.near.computeBoundingSphere(); if (b) L.far.computeBoundingSphere(); st.near += a; st.far += b; st.nearTris += a * L.nearTri; st.farTris += b * L.farTri; } };
  // round 2: log steps where a footpath climbs (half-buried, 0.07 m showing; decorative, no collision: the slope itself is the walking surface)
  out.steps = 0; out.posts = 0; out.obstacles = [];
  if (r2 === false) return out;                                                                            // ?pathsr2=0: round 1 dressing only
  if ((data.steps || []).length) {
    const mat = new T.MeshStandardMaterial({ color: new T.Color(0.20, 0.13, 0.08), roughness: 0.95, metalness: 0 });     // weathered timber (the flora bark material expects vertex colours and rendered black)
    const geo = new T.CylinderGeometry(0.075, 0.08, 1, 7, 1); geo.rotateZ(Math.PI / 2);                  // axis along local x
    const im = new T.InstancedMesh(geo, mat, data.steps.length);
    data.steps.forEach(([x, n, z, yaw, L], i) => { const j1 = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1, j2 = Math.abs(Math.sin(i * 78.233 + 1.7) * 43758.5453) % 1, j3 = Math.abs(Math.sin(i * 37.719 + 4.1) * 43758.5453) % 1;       // hand-set logs: a few degrees off square, uneven lengths, uneven bedding
      tmp.position.set(x, Math.max(z, heightAt(x, n)) - 0.01 - 0.022 * j3, -n); tmp.rotation.set(0, -yaw + (j1 - 0.5) * 0.14, (j2 - 0.5) * 0.05); tmp.scale.set(L * (0.9 + 0.18 * j2), 0.9 + 0.2 * j1, 1); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); });   // local x (log axis) -> (cos b, 0, sin b): across a path of plan bearing b
    im.name = 'PATHS_LOG_STEPS'; im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); out.meshes.push(im); out.steps = data.steps.length;
  }
  // round 2: fingerposts at the junctions. Timber post + one pointed arm per destination, painted by district (town cream, quay blue, caravans ochre, tea green, crag violet, hall red)
  const posts = data.posts || [];
  if (posts.length) {
    const wood = new T.MeshStandardMaterial({ color: new T.Color(0.24, 0.16, 0.10), roughness: 0.9, metalness: 0 });
    const paint = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
    const postGeo = new T.BoxGeometry(0.13, 2.45, 0.13); postGeo.translate(0, 1.2, 0);
    const capGeo = new T.BoxGeometry(0.2, 0.06, 0.2); capGeo.translate(0, 2.45, 0);
    const arm = signs ? null : (() => { const L = 0.78, h = 0.085, t = 0.035, tip = 0.13, pts = [[0.04, -h], [L - tip, -h], [L, 0], [L - tip, h], [0.04, h]], pos = [], idx = [];
      for (const s of [-t / 2, t / 2]) for (const [a, b] of pts) pos.push(a, b, s);
      const N = pts.length; for (let i = 1; i < N - 1; i++) { idx.push(0, i + 1, i); idx.push(N, N + i, N + i + 1); }
      for (let i = 0; i < N; i++) { const j = (i + 1) % N; idx.push(i, j, N + i, j, N + j, N + i); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const g2 = g.toNonIndexed(); g2.computeVertexNormals(); return g2; })();
    const nArms = posts.reduce((a, p) => a + p.boards.length, 0);
    const imP = new T.InstancedMesh(postGeo, wood, posts.length), imC = new T.InstancedMesh(capGeo, wood, posts.length), imA = signs ? null : new T.InstancedMesh(arm, paint, nArms); let k = 0; const col = new T.Color();
    posts.forEach((p, i) => { const y = Math.max(p.z, heightAt(p.x, p.n)) - 0.05; tmp.position.set(p.x, y, -p.n); tmp.rotation.set(0, 0.3 * i, 0); tmp.scale.set(1, 1, 1); tmp.updateMatrix(); imP.setMatrixAt(i, tmp.matrix); imC.setMatrixAt(i, tmp.matrix);
      if (!signs) for (const b of p.boards) { tmp.position.set(p.x, y + b.h, -p.n); tmp.rotation.set(0, Math.PI / 2 - b.yaw, 0); tmp.updateMatrix(); imA.setMatrixAt(k, tmp.matrix); imA.setColorAt(k, col.setRGB(...b.col)); k++; }      // arm +x -> (sin b, 0, -cos b): the plan bearing b
      out.obstacles.push({ src: 'PATHS:fingerpost', group: 'post', x: p.x, z: -p.n, w: 0.3, d: 0.3, h: 2.5 }); });
    if (signs) out.signs = buildSignBoards(T, posts, { heightAt, group });
    for (const im of [imP, imC, imA].filter(Boolean)) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); out.meshes.push(im); }
    imP.name = 'PATHS_FINGERPOSTS'; if (imA) imA.name = 'PATHS_FINGERPOST_ARMS'; out.posts = posts.length;
  }
  return out;
}

// Final navigation pass (V-01): low timber post-and-rail along the exposed edge of Porters' Way (data/edge-rails-v1.json, source/edge_rails.py).
// Posts every ~2 m (0.11 x 0.95 m), two rails (y 0.45 and 0.85), the same timber as the fingerposts and the town fences. Colliders: one thin oriented box per span (group 'post', so the camera
// ignores them like the other thin posts), 0.12 m deep, 1.1 m high; the rail line stands 0.30 m outside the tread edge, so the usable tread keeps its full width. ?railing=0 removes it.
export function createEdgeRails(T, { group, data, heightAt }) {
  const out = { meshes: [], obstacles: [], posts: 0, spans: 0, length_m: 0 }; const rails = (data && data.rails) || []; if (!rails.length) return out;
  const wood = new T.MeshStandardMaterial({ color: new T.Color(0.24, 0.16, 0.10), roughness: 0.92, metalness: 0 }), tmp = new T.Object3D();
  let np = 0, ns = 0; for (const r of rails) { np += r.posts.length; ns += r.posts.length - 1; }
  const imP = new T.InstancedMesh(new T.BoxGeometry(0.11, 0.95, 0.11), wood, np), imR = new T.InstancedMesh(new T.BoxGeometry(1, 0.07, 0.07), wood, ns * 2); let ip = 0, ir = 0;
  for (const r of rails) { const P = r.posts;
    P.forEach(([x, n], i) => { tmp.position.set(x, heightAt(x, n) + 0.475 - 0.03, -n); tmp.rotation.set(0, 0.7 * i, 0); tmp.scale.set(1, 1, 1); tmp.updateMatrix(); imP.setMatrixAt(ip++, tmp.matrix); out.posts++; });
    for (let i = 0; i < P.length - 1; i++) { const [x1, n1] = P[i], [x2, n2] = P[i + 1], len = Math.hypot(x2 - x1, n2 - n1), cx = (x1 + x2) / 2, cn = (n1 + n2) / 2, ux = (x2 - x1) / len, un = (n2 - n1) / len, base = Math.max(heightAt(x1, n1), heightAt(x2, n2), heightAt(cx, cn)), ang = Math.atan2(un, ux);
      for (const y of [0.45, 0.85]) { tmp.position.set(cx, base + y - 0.03, -cn); tmp.rotation.set(0, ang, 0); tmp.scale.set(len, 1, 1); tmp.updateMatrix(); imR.setMatrixAt(ir++, tmp.matrix); }      // local x along the span: world (cos a, 0, -sin a) = plan bearing a
      const c = Math.abs(Math.cos(ang)), sn = Math.abs(Math.sin(ang));
      out.obstacles.push({ src: 'PATHS:edge-rail', group: 'post', x: cx, z: -cn, w: len * c + 0.12 * sn, d: len * sn + 0.12 * c, h: 1.1, oriented: { rotation: ang, w: len, d: 0.12 } }); out.spans++; out.length_m += len; } }
  for (const [im, nm] of [[imP, 'PATHS_EDGE_RAIL_POSTS'], [imR, 'PATHS_EDGE_RAILS']]) { im.name = nm; im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); out.meshes.push(im); }
  out.length_m = Math.round(out.length_m * 10) / 10; return out;
}
