// Merchant Citadel P3-B batch 2: third-party flora (Quaternius Stylized Nature MegaKit Standard, CC0) as distance-managed instanced sets.
// One InstancedMesh per (prototype primitive, LOD). Every ~0.4 s (or when the camera moved 3 m) the instances are re-bucketed by distance: L0 near, L1 (decimated trees) mid,
// nothing beyond the prototype's cull range. Small ground cover is only drawn near the camera; rocks are always drawn. Trees cast shadows at L0 only.
export async function loadFlora(T, { group, params, isl, time = { value: 0 }, say = () => {}, teaAt = null, keep = null }) {
  const get = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
  const data = await get('data/island-flora.json');
  // path network v2: instances (and their trunk / boulder colliders) standing in a path corridor are dropped; `keep` is null with ?paths=v1
  if (keep) { const BIG = /^(CommonTree|Pine|TwistedTree|DeadTree|Rock_Medium)/; data.pathRemoved = {};
    for (const [nm, list] of Object.entries(data.instances)) { const kept = list.filter(([x, n]) => keep(x, n, BIG.test(nm))); data.pathRemoved[nm] = list.length - kept.length; data.instances[nm] = kept; }
    data.trunks = data.trunks.filter((t) => keep(t.x, t.n, true)); data.rocks_solid = data.rocks_solid.filter((r) => keep(r.x, r.n, true)); }
  say('loading flora (GLB)…'); const t0 = performance.now();
  const gltf = await new T.GLTFLoader().loadAsync(params.get('floraglb') || 'assets-p3b2/flora.glb'); const loadMs = performance.now() - t0;
  const nodes = {}; gltf.scene.children.forEach((c) => { nodes[c.name] = c; });
  const prims = (name) => { const n = nodes['F_' + name]; const out = []; if (!n) return out; n.updateMatrixWorld(true); n.traverse((c) => { if (c.isMesh) out.push(c); }); return out; };
  const tmp = new T.Object3D(), mats = new Set();
  // cull ranges (m) per prototype family: [L0 range, L1 range (trees), draw cap]
  const RANGE = (name) => /^(CommonTree|Pine|TwistedTree|DeadTree)/.test(name) ? [36, 460] : /^(Bush|Fern|Plant|Mushroom)/.test(name) ? [60, 0] : /^Rock_Medium/.test(name) ? [1e9, 0] : /^(Flower_._Group)/.test(name) ? [24, 0] : /^(Flower|Clover|Grass|Pebble|RockPath)/.test(name) ? [32, 0] : [50, 0];
  // P3-B batch 3 WP2: the per-family albedo multiplier table is gone. The pack's pastel textures get one global grade in the shader (saturation x1.25, albedo x0.72), the same for every family;
  // the only data fix left is the pack's pure-white twisted-tree leaf MASK texture (colour came from the Pro shader), which needs a green because it carries none. `?grade=0` shows the ungraded pack.
  const GRADE = params.get('grade') !== '0';
  const MASK_TINT = [[/^Leaves_TwistedTree/, [0.30, 0.47, 0.19]]];
  // foliage near the lens dithers away (camera standing in a grove must not be blinded by leaf cards): fully visible beyond 3.4 m, gone inside 1.0 m
  const nearFade = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', '{ float nd = length(vViewPosition); float nk = smoothstep(1.0, 3.4, nd); float nt = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (nk < nt) discard; }\n#include <alphatest_fragment>'); };
  // wind: leaves, grass, flowers, ferns and tree bark sway with a per-instance phase; displacement grows with the square of the local height, so bases stay planted (rocks and pebbles do not move)
  const WIND = (name) => params.get('wind') === '0' ? 0 : /^Bark|^Leaves|^Flowers|^Grass|Fern|Plant|Mushroom/.test(name) ? (/^Bark|^Leaves_(Normal|Twisted|Pine|Dead)/.test(name) ? 0.012 : 0.05) : 0;
  const compile = (amp) => (shader) => {
    nearFade(shader); shader.uniforms.uTimeF = time; shader.uniforms.uWind = { value: amp };
    if (amp > 0) shader.vertexShader = shader.vertexShader.replace('#include <common>', 'uniform float uTimeF;\nuniform float uWind;\n#include <common>').replace('#include <begin_vertex>', `#include <begin_vertex>
{ float hh = max(position.y, 0.0); vec3 ip = instanceMatrix[3].xyz; float ph = ip.x*0.37 + ip.z*0.23; float w1 = sin(uTimeF*1.5 + ph + position.x*0.4) * 0.6 + sin(uTimeF*2.6 + ph*1.9 + position.z*0.5) * 0.4;
  transformed.x += w1 * uWind * hh * hh * 0.35; transformed.z += cos(uTimeF*1.2 + ph) * uWind * hh * hh * 0.22; }`);
    if (GRADE) shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n{ float gl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = mix(vec3(gl), diffuseColor.rgb, 1.25) * 0.72; }');
  };
  const sets = [];
  // P3-B batch 5 (WP-D): the tea-row bushes (Bush_Common on the ground map's tea soil strips) become clipped tea hedges: 1.5x wider and 0.7x as tall, so neighbours 1.15 m
  // apart along a contour row merge into one flat-topped hedge; darker, warmer tea green; drawn to 120 m (170 m was measured: +160k submitted triangles at the aerial cameras for little gain).
  // The data file is unchanged (wildlife cover still uses every bush). ?tea=b4 restores the separate round bushes.
  const TEA = teaAt && params.get('tea') !== 'b4' ? { shape: [1.5, 0.7], tint: new T.Color(0.70, 0.86, 0.58), range: 120 } : null;
  const groups = Object.entries(data.instances).flatMap(([name, list]) => (TEA && name === 'Bush_Common') ? [[name, list.filter(([x, n]) => teaAt(x, n) <= 0.3)], ['TeaHedge', list.filter(([x, n]) => teaAt(x, n) > 0.3), name]] : [[name, list]]);
  for (const [name, list, proto] of groups) {
    const p0 = prims((proto || name) + '_L0'), p1 = prims((proto || name) + '_L1'); if (!p0.length) { console.warn('flora prototype missing', name); continue; }
    const [r0, r1] = name === 'TeaHedge' ? [TEA.range, 0] : RANGE(name), isTree = /^(CommonTree|Pine|TwistedTree|DeadTree)/.test(name), pos = list;
    const make = (ps, tag) => ps.map((src) => { const im = new T.InstancedMesh(src.geometry, src.material, pos.length); im.name = 'FL_' + name + tag; im.count = 0; im.frustumCulled = false; im.castShadow = isTree && tag === '_L0'; im.receiveShadow = true;
      const m = src.material; if (!mats.has(m)) { mats.add(m); m.side = T.DoubleSide; if (m.alphaTest === 0 && m.map && /Leaves|Leaf|Flowers|Grass/.test(m.name)) m.alphaTest = 0.5; m.roughness = Math.max(m.roughness ?? 0.9, 0.85); m.metalness = 0; const t = MASK_TINT.find(([re]) => re.test(m.name)); if (t) m.color.setRGB(...t[1]); m.userData.extraCompile = compile(WIND(m.name)); } group.add(im); return im; });
    sets.push({ name, pos, r0, r1, vary: params.get('ivar') !== '0' && !/^(Rock|Pebble|RockPath)/.test(name), a0: make(p0, '_L0'), a1: p1.length ? make(p1, '_L1') : [], m: new T.Object3D().matrix.constructor, shape: name === 'TeaHedge' ? TEA.shape : null, tint: name === 'TeaHedge' ? TEA.tint : null });
  }
  // ledge rocks (cliff outcrops): always drawn, three variants
  const ledgeSets = [];
  { const ls = data.ledge_rocks || []; ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'].forEach((nm, k) => { const list = ls.filter((_, i) => i % 4 === 0 && (i / 4 | 0) % 3 === k); const ps = prims(nm + '_L0'); if (!ps.length || !list.length) return;
      ps.forEach((src) => { const im = new T.InstancedMesh(src.geometry, src.material, list.length); list.forEach(([x, n, z, yaw, s], i) => { tmp.position.set(x, z, -n); tmp.rotation.set(0.25 * Math.sin(i), yaw, 0.2 * Math.cos(i)); tmp.scale.setScalar(s * 0.55); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); }); im.name = 'FL_ledge_' + nm; im.receiveShadow = true; im.frustumCulled = false; group.add(im); ledgeSets.push(im); }); }); }
  const stats = { drawn: 0, l0: 0, l1: 0, updates: 0, ms: 0 }; let last = -1e9, lx = 1e9, lz = 1e9;
  const vcol = new T.Color(), hash = (x, n) => { const v = Math.sin(x * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
  const colourOf = (x, n) => { const a = hash(x, n), b = hash(n, x * 1.7), br = 0.86 + 0.28 * a; return vcol.setRGB(br * (0.94 + 0.12 * b), br * (0.97 + 0.10 * a * b), br * (0.92 + 0.14 * (1 - b))); };   // per-instance brightness / hue jitter (instance colour)
  // P3-B batch 4: instance-level frustum culling (the sets are InstancedMeshes with frustumCulled = false, so everything inside the distance range used to be submitted, including what is behind the camera)
  // plus optional spatial cells (?fcells=<metres>, default 32, 0 = flat list; measured 0/16/32/64 in docs 02) that let whole groups of instances be rejected by distance and view cone before any per-instance work. `?fcull=0` restores batch 3.
  // Shadow casters are never culled (trees at L0 range); everything else casts no shadow, so culling it by the main view is safe.
  const CULL = params.get('fcull') !== '0', CELL = Number(params.get('fcells') ?? 32), MARGIN = Number(params.get('fmargin') ?? 1.5);
  for (const s of sets) { const g0 = s.a0[0] && s.a0[0].geometry; if (g0) { g0.computeBoundingSphere(); s.rad = g0.boundingSphere.radius; } else s.rad = 1; s.tree = /^(CommonTree|Pine|TwistedTree|DeadTree)/.test(s.name); s.cells = null;
    if (CELL > 0) { const m = new Map(); s.pos.forEach((p, i) => { const k = Math.floor(p[0] / CELL) + ',' + Math.floor(-p[1] / CELL); let c = m.get(k); if (!c) { c = { x: (Math.floor(p[0] / CELL) + 0.5) * CELL, z: (Math.floor(-p[1] / CELL) + 0.5) * CELL, idx: [], maxSc: 0 }; m.set(k, c); } c.idx.push(i); c.maxSc = Math.max(c.maxSc, p[4]); }); s.cells = [...m.values()]; } }
  const lastFwd = [0, 0, 0]; let lastBuild = -1e9;
  function update(cam, t, camera) {
    const cullOn = CULL && camera; let fwdChanged = false, e = null, tx = 0, ty = 0;
    if (cullOn) { camera.updateMatrixWorld(true); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); e = camera.matrixWorldInverse.elements; ty = Math.tan(camera.fov * Math.PI / 360) * 1.04; tx = ty * (camera.aspect || 1.78);
      const m = camera.matrixWorld.elements, fx = -m[8], fy = -m[9], fz = -m[10]; fwdChanged = fx * lastFwd[0] + fy * lastFwd[1] + fz * lastFwd[2] < 0.99966; if (fwdChanged) { lastFwd[0] = fx; lastFwd[1] = fy; lastFwd[2] = fz; } }
    const dx = cam.x - lx, dz = cam.z - lz, moved = dx * dx + dz * dz >= 0.09; if (!(Math.abs(t - last) >= 0.4 || (moved && Math.abs(t - lastBuild) >= 0.05) || (fwdChanged && Math.abs(t - lastBuild) >= 0.05))) return;      // |dt|: the capture helpers call tick(0)
    last = t; lastBuild = t; lx = cam.x; lz = cam.z; const c0 = performance.now(); let n0 = 0, n1 = 0, cull = 0, seen = 0;
    const vis = (x, y, z, r) => { const vz = e[2] * x + e[6] * y + e[10] * z + e[14]; if (vz > r) return false; const vx = e[0] * x + e[4] * y + e[8] * z + e[12], vy = e[1] * x + e[5] * y + e[9] * z + e[13], f = -vz; return Math.abs(vx) <= f * tx + r && Math.abs(vy) <= f * ty + r; };
    for (const s of sets) {
      const r0s = s.r0 * s.r0, r1s = s.r1 * s.r1; let c = 0, d = 0;
      const place = (i) => { const [x, n, z, yaw, sc] = s.pos[i], ex = x - cam.x, ez = -n - cam.z, d2 = ex * ex + ez * ez; if (d2 >= r1s && d2 >= r0s) return; seen++;
        const near = d2 < r0s; if (cullOn && !(s.tree && near) && d2 > 9 && !vis(x, z, -n, s.rad * sc * 1.1 + MARGIN)) { cull++; return; }
        tmp.position.set(x, z, -n); tmp.rotation.set(0, yaw, 0); if (s.shape) tmp.scale.set(sc * s.shape[0], sc * s.shape[1], sc * s.shape[0]); else tmp.scale.setScalar(sc); tmp.updateMatrix();
        if (near) { for (const im of s.a0) im.setMatrixAt(c, tmp.matrix); if (s.vary) { const cc = colourOf(x, n); if (s.tint) cc.multiply(s.tint); for (const im of s.a0) im.setColorAt(c, cc); } c++; }
        else if (s.a1.length) { for (const im of s.a1) im.setMatrixAt(d, tmp.matrix); if (s.vary) { const cc = colourOf(x, n); for (const im of s.a1) im.setColorAt(d, cc); } d++; } };
      if (s.cells) { const reach = Math.sqrt(Math.max(r0s, s.a1.length ? r1s : r0s)); for (const cl of s.cells) { const cr = CELL * 0.7072 + s.rad * cl.maxSc; const cx = cl.x - cam.x, cz = cl.z - cam.z; if (Math.hypot(cx, cz) - cr > reach) continue;
          if (cullOn && !(s.tree && Math.hypot(cx, cz) - cr < s.r0) && Math.hypot(cx, cz) > cr + 3 && !vis(cl.x, 0, cl.z, cr + 60)) { cull += cl.idx.length; continue; }                    // cells use a tall margin (heights vary): reject only what is clearly beside or behind the view
          for (const i of cl.idx) place(i); } }
      else for (let i = 0; i < s.pos.length; i++) place(i);
      for (const im of s.a0) { im.count = c; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; } for (const im of s.a1) { im.count = d; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; } n0 += c; n1 += d;
    }
    stats.l0 = n0; stats.l1 = n1; stats.drawn = n0 + n1; stats.culled = cull; stats.seen = seen; stats.updates++; stats.ms += performance.now() - c0;
  }
  // collision proxies (trunks and big boulders replace the batch 1 procedural ones)
  const obstacles = []; for (const t of data.trunks) obstacles.push({ src: 'P3B2:trunk', group: 'post', x: t.x, z: -t.n, w: t.r * 2, d: t.r * 2, h: 3.4 });
  for (const r of data.rocks_solid) obstacles.push({ src: 'P3B2:rock', group: 'prop', x: r.x, z: -r.n, w: r.r * 1.5, d: r.r * 1.5, h: 1.3 });
  const tri = (ps) => ps.reduce((a, g) => a + (g.geometry.index ? g.geometry.index.count : g.geometry.attributes.position.count) / 3, 0);
  const info = () => { const o = {}; for (const s of sets) o[s.name] = { instances: s.pos.length, l0_tris_each: tri(prims(s.name + '_L0')), l1_tris_each: s.a1.length ? tri(prims(s.name + '_L1')) : 0 }; return o; };
  return { data, sets, ledgeSets, update, stats, obstacles, loadMs, info, nodes, perches: data.perches, habitats: data.habitats, keepouts: data.keepouts, materials: mats,
    triangles(cam) { let t = 0; for (const s of sets) { for (const im of s.a0) t += im.count * (im.geometry.index ? im.geometry.index.count : im.geometry.attributes.position.count) / 3; for (const im of s.a1) t += im.count * (im.geometry.index ? im.geometry.index.count : im.geometry.attributes.position.count) / 3; } for (const im of ledgeSets) t += im.count * (im.geometry.index ? im.geometry.index.count : im.geometry.attributes.position.count) / 3; return t; } };
}
