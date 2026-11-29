// Merchant Citadel P3-B batch 5 (WP-A): Cloudfall reconstruction. Preview-side only: no terrain, GLB or collider change.
// Why the batch 2-4 fall read as a thin white strip: it was the GLB ribbon (2.8 m wide at the lip, 6 m at the foot) pressed onto the cliff face, ending 24 m down
// in one mist blob on a ledge, shaded almost uniformly white (no water body, no depth, no acceleration, no breakup).
// The cliff under the lip recedes (face x 90.6 at y -12, 85.6 at -30, 75 at -36; nothing below x >= 92), so water leaving the lip at stream speed clears the rock:
// this version lets Cloudfall do what its name says and drop past the island's underside into the cloud sea.
//   - a curved, accelerating water column on a ballistic path (glassy rollover at the lip, streaks that aerate with the drop, strands that tear apart below
//     about 40 % of the fall, then dissolve), built as a core, a back sheet (thickness from the side), an outer veil and three torn strands, merged into one mesh (about 6.5k triangles);
//   - one instanced, GPU-animated billboard set for column spray, lip spray and the mist plume where the water meets the clouds (no per-frame CPU matrix work;
//     instance count is reduced with camera distance, the plume is the distant representation);
//   - the old batch 2-4 ribbon, layers, spray and mist are hidden and no longer updated. ?fall=b4 restores them.
export function createCloudfall(T, { group, time, stream, params, io }) {
  let sg = null; stream.traverse((o) => { if (o.isMesh && !sg) sg = o.geometry; }); if (!sg) return null;
  const P = sg.attributes.position, rows = P.count / 2, V3 = T.Vector3;
  const mid = (k) => new V3((P.getX(k) + P.getX(rows + k)) / 2, (P.getY(k) + P.getY(rows + k)) / 2, (P.getZ(k) + P.getZ(rows + k)) / 2);
  const end = mid(rows - 1), back = mid(rows - 5), dir = new V3(end.x - back.x, 0, end.z - back.z).normalize(), lat = new V3(-dir.z, 0, dir.x);
  const streamW = Math.hypot(P.getX(rows - 1) - P.getX(2 * rows - 1), P.getZ(rows - 1) - P.getZ(2 * rows - 1));
  // lip: 2.45 m beyond the stream end, just above the lip rock (terrain -7.84 at x 90)
  const LIP = end.clone().addScaledVector(dir, 2.45); LIP.y = end.y + 0.30;
  const V0 = 2.6, TMAX = 4.45, W0 = 4.4, WG = 2.2, PRE = 7;                       // lip speed m/s, fall time s (drop 97 m), lip width, width growth m/s, rows on the lip run-up
  const pathAt = (t, out = new V3()) => t < 0 ? out.copy(LIP).lerp(end, -t).setY(LIP.y + (end.y - LIP.y) * (-t) * (-t)) : out.copy(LIP).addScaledVector(dir, V0 * t).setY(LIP.y - 4.9 * t * t);
  const widthAt = (t) => t < 0 ? W0 + (streamW - W0) * (-t) : W0 + WG * t;
  const tRows = []; for (let k = PRE; k > 0; k--) tRows.push(-k / PRE); for (let k = 0; k <= 64; k++) tRows.push(TMAX * Math.pow(k / 64, 1.15));

  const NOISE = `float cfH(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float cfN(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(cfH(i),cfH(i+vec2(1.,0.)),f.x),mix(cfH(i+vec2(0.,1.)),cfH(i+vec2(1.,1.)),f.x),f.y); }`;
  // one sheet: lateral span [x0, x1] of the local width, pushed out along the sheet normal, bulging outward in the middle (a falling sheet is convex, not flat).
  // All sheets are merged into ONE mesh (one transparent draw, two with the double side): measured at Counting Crag, three or more separate transparent sheets
  // cost about 2 ms per frame even when culled out of view, one merged mesh costs nothing measurable. Layer parameters travel as vertex attributes.
  const G = { pos: [], uv: [], fall: [], l0: [], l1: [], deep: [], lite: [], idx: [] };
  function sheet(name, { x0 = -1, x1 = 1, wMul = 1, out = 0, bulge = 0.16, cols = 14, from = 0, sp = 1, ph = 0, a = 0.9, deep = [0.07, 0.22, 0.29], lite = [0.30, 0.52, 0.60], emit = 0.14, aer = 1, strands = 0, rag = 1 }) {
    const base = G.pos.length / 3, p = new V3(), q = new V3(), tg = new V3(), nrm = new V3(), up = new V3(0, 1, 0), outRef = new V3().copy(dir).add(up);
    const list = tRows.filter((t) => t >= from - 1e-6);
    let acc = 0; const rowS = []; list.forEach((t, r) => { if (t <= 0) rowS.push(t * 2.45); else { pathAt(list[r - 1], p); pathAt(t, q); acc += p.distanceTo(q); rowS.push(acc); } });   // metres below the lip (run-up negative)
    list.forEach((t, r) => {
      pathAt(t, p); pathAt(t + 0.02, q); tg.copy(q).sub(p).normalize(); nrm.crossVectors(lat, tg).normalize(); if (nrm.dot(outRef) < 0) nrm.negate();
      const w = widthAt(t) * wMul, wob = 0.18 * Math.sin(t * 2.3 + ph) * Math.min(1, Math.max(0, t));
      for (let c = 0; c <= cols; c++) {
        const x = x0 + (x1 - x0) * c / cols, b = bulge * Math.sqrt(Math.max(0, 1 - x * x)) * w * Math.min(1, Math.max(0.08, 0.08 + 1.3 * t));   // elliptical cross-section: flat on the lip run-up, full volume 0.7 s into the fall
        G.pos.push(p.x + lat.x * (x * w / 2 + wob) + nrm.x * (out + b), p.y + nrm.y * (out + b), p.z + lat.z * (x * w / 2 + wob) + nrm.z * (out + b));
        G.uv.push(c / cols, r / (list.length - 1)); G.fall.push(rowS[r], Math.max(0, t) / TMAX);
        G.l0.push(sp, ph, a, emit); G.l1.push(aer, strands, rag, 0); G.deep.push(...deep); G.lite.push(...lite);
      }
    });
    for (let r = 0; r < list.length - 1; r++) for (let c = 0; c < cols; c++) { const i = base + r * (cols + 1) + c; G.idx.push(i, i + cols + 1, i + 1, i + 1, i + cols + 1, i + cols + 2); }
    return name;
  }
  const layers = [   // index order = draw order inside the merged mesh: back sheet first, then core, veil and the torn strands in front
    sheet('CF5_BACK', { wMul: 0.88, out: -0.05, bulge: -0.26, rag: 0.3, a: 0.80, sp: 0.9, ph: 5.1, deep: [0.05, 0.16, 0.21], emit: 0.08 }),
    sheet('CF5_CORE', { wMul: 0.88, out: 0.0, bulge: 0.28, rag: 0.3, a: 0.94, sp: 1.0, ph: 0.0 }),
    sheet('CF5_VEIL', { wMul: 1.16, out: 0.22, bulge: 0.30, a: 0.58, sp: 1.25, ph: 2.7, deep: [0.36, 0.55, 0.63], lite: [0.70, 0.84, 0.90], emit: 0.24, aer: 1.3 }),
    sheet('CF5_STRAND_A', { x0: 0.30, x1: 0.62, wMul: 1.25, out: 0.85, bulge: 0.05, cols: 4, from: TMAX * 0.18, a: 0.70, sp: 1.6, ph: 7.3, aer: 1.4, strands: 0.25 }),
    sheet('CF5_STRAND_B', { x0: -0.70, x1: -0.38, wMul: 1.30, out: 0.70, bulge: 0.05, cols: 4, from: TMAX * 0.26, a: 0.66, sp: 1.45, ph: 9.1, aer: 1.4, strands: 0.25 }),
    sheet('CF5_STRAND_C', { x0: -0.12, x1: 0.14, wMul: 1.40, out: 1.05, bulge: 0.0, cols: 3, from: TMAX * 0.40, a: 0.60, sp: 1.9, ph: 3.3, aer: 1.6, strands: 0.35 }),
  ];
  const g = new T.BufferGeometry(), F = (arr, k) => new T.Float32BufferAttribute(arr, k);
  g.setAttribute('position', F(G.pos, 3)); g.setAttribute('uv', F(G.uv, 2)); g.setAttribute('aFall', F(G.fall, 2)); g.setAttribute('aL0', F(G.l0, 4)); g.setAttribute('aL1', F(G.l1, 4)); g.setAttribute('aDeep', F(G.deep, 3)); g.setAttribute('aLite', F(G.lite, 3)); g.setIndex(G.idx); g.computeVertexNormals();
  const m = new T.MeshStandardMaterial({ name: 'CF5_WATER', color: 0xffffff, roughness: 0.32, metalness: 0, transparent: true, depthWrite: false, side: T.DoubleSide });
  m.userData.extraCompile = function cloudfallB5(shader) {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'attribute vec2 aFall; attribute vec4 aL0; attribute vec4 aL1; attribute vec3 aDeep; attribute vec3 aLite;\nvarying vec2 vFall; varying vec2 vCfUv; varying vec4 vL0; varying vec4 vL1; varying vec3 vDeep; varying vec3 vLite;\n#include <common>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFall = aFall; vCfUv = uv; vL0 = aL0; vL1 = aL1; vDeep = aDeep; vLite = aLite;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', 'varying vec2 vFall; varying vec2 vCfUv; varying vec4 vL0; varying vec4 vL1; varying vec3 vDeep; varying vec3 vLite;\nuniform float uTime;\n' + NOISE + '\n#include <common>')
      .replace('#include <color_fragment>', `#include <color_fragment>
{ float u = vCfUv.x, s = vFall.x, fn = vFall.y, t = uTime * vL0.x, ph = vL0.y, rag = vL1.z;
  float n1 = cfN(vec2(u*6.0 + ph, s*0.15 - t*1.45)), n2 = cfN(vec2(u*15.0 - ph*1.3, s*0.40 - t*2.80)), n3 = cfN(vec2(u*34.0 + ph*2.1, s*1.00 - t*4.40));
  float streak = n1*0.5 + n2*0.32 + n3*0.18;
  float glass = 1.0 - smoothstep(0.0, 6.0, s);                          // smooth glassy tongue over the lip
  float aer = smoothstep(1.0, 55.0, s) * vL1.x;                         // the column whitens (aerates) as it accelerates
  float foam = smoothstep(0.40 - 0.12*aer, 0.60 - 0.10*aer, streak);
  float ed = min(u, 1.0 - u), edgeFoam = 1.0 - smoothstep(0.02, 0.18, ed);
  float crest = exp(-pow((s - 0.5)/0.6, 2.0)) + 0.5*(1.0 - smoothstep(-1.6, -0.6, s))*smoothstep(-2.45, -1.9, s);   // rolling crest at the edge and churn where the stream piles up
  vec3 col = mix(vDeep, vLite, 0.30 + 0.45*n1 + 0.25*glass);
  col = mix(col, vec3(0.96, 0.98, 1.0), clamp(foam*(0.72 + 0.28*aer)*(1.0 - 0.55*glass) + 0.45*aer*aer + 0.45*edgeFoam + 0.75*crest, 0.0, 1.0));
  diffuseColor.rgb = col;
  float brk = smoothstep(0.30, 0.92, fn) + vL1.y;                        // below ~40 % of the drop the sheet tears into strands
  float keep = smoothstep(0.26 + 0.42*brk, 0.50 + 0.36*brk, streak + 0.22*n1 - 0.10*brk);
  float ragged = smoothstep(0.0, (0.08 + 0.12*n2 + 0.10*fn)*rag + 0.002, ed + (n3 - 0.5)*0.06*rag);
  diffuseColor.a = vL0.z * ragged * mix(1.0, keep, clamp(brk, 0.0, 1.0)) * (1.0 - smoothstep(0.80, 1.0, fn)) * smoothstep(-2.45, -1.75, s) * (0.86 + 0.14*glass); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vL0.w;');
  };
  const water = new T.Mesh(g, m); water.name = 'CF5_WATER'; water.renderOrder = 2; water.castShadow = false; water.receiveShadow = false; group.add(water);
  const sheets = [water];

  // ---------------------------------------------------------------------------------------------- spray and mist: one instanced, shader-animated billboard set
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g2 = cv.getContext('2d'); g2.filter = 'blur(6px)';
  let sd = 23; const rn = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 9; i++) { const r = 18 + 16 * rn(), x = 64 + (rn() - 0.5) * 44, y = 64 + (rn() - 0.5) * 36, gr = g2.createRadialGradient(x, y, 1, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 128, 128); }
  const tex = io.own(new T.CanvasTexture(cv)); tex.colorSpace = T.SRGBColorSpace;
  const PLUME = 26, COLUMN = 72, LIPN = 14, N = PLUME + COLUMN + LIPN;
  // the vendored three build exports InstancedMesh but not InstancedBufferGeometry / InstancedBufferAttribute: borrow the attribute class from an InstancedMesh
  const geo = new T.PlaneGeometry(1, 1), IBA = new T.InstancedMesh(new T.BufferGeometry(), undefined, 1).instanceMatrix.constructor;
  const A = new Float32Array(N * 4), B = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const mode = i < PLUME ? 1 : i < PLUME + COLUMN ? 0 : 2; A[i * 4] = rn(); A[i * 4 + 1] = mode;
    if (mode === 1) { const tail = i >= PLUME - 8; A[i * 4 + 2] = tail ? 26 + 22 * rn() : 16 + 18 * rn(); A[i * 4 + 3] = tail ? 0.34 : 0.50 + 0.2 * rn(); B[i * 3] = (rn() - 0.5) * (tail ? 34 : 18); B[i * 3 + 1] = (rn() - 0.3) * (tail ? 26 : 10); B[i * 3 + 2] = tail ? -14 - 16 * rn() : -6 + 14 * rn(); }
    else if (mode === 0) { A[i * 4 + 2] = 2.6 + 3.2 * rn(); A[i * 4 + 3] = 0.10 + 0.12 * rn(); B[i * 3] = 0.09 + 0.10 * rn(); B[i * 3 + 1] = (rn() - 0.5) * 2.1; B[i * 3 + 2] = rn(); }
    else { A[i * 4 + 2] = 0.8 + 1.2 * rn(); A[i * 4 + 3] = 0.45 + 0.25 * rn(); B[i * 3] = 0.7 + 0.8 * rn(); B[i * 3 + 1] = (rn() - 0.5) * W0 * 1.05; B[i * 3 + 2] = 0; }
  }
  geo.setAttribute('aA', new IBA(A, 4)); geo.setAttribute('aB', new IBA(B, 3));
  const v3 = (v) => `vec3(${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)})`;
  const mistMat = new T.ShaderMaterial({ name: 'CF5_MIST', transparent: true, depthWrite: false, uniforms: { uTime: time, uMap: { value: tex } },
    vertexShader: `attribute vec4 aA; attribute vec3 aB; uniform float uTime; varying vec2 vUv; varying float vA;
const vec3 LIP = ${v3(LIP)}, DIR = ${v3(dir)}, LAT = ${v3(lat)}; const float V0 = ${V0.toFixed(3)}, TM = ${TMAX.toFixed(3)};
vec3 pathAt(float t){ return LIP + DIR*V0*t + vec3(0.0, -4.9*t*t, 0.0); }
void main(){ float seed = aA.x, mode = aA.y, sz = aA.z, a = aA.w; vec3 c;
  if (mode < 0.5) { float p = fract(uTime*aB.x + seed); float tt = TM*(0.05 + 0.90*p); float w = ${W0.toFixed(2)} + ${WG.toFixed(2)}*tt;
    c = pathAt(tt) + LAT*(aB.y*w*0.55) + DIR*(0.5 + (0.6 + 2.2*aB.z)*p*p*2.0) ; sz *= 0.45 + 2.2*p; a *= smoothstep(0.0, 0.10, p)*(1.0 - smoothstep(0.65, 1.0, p)); }
  else if (mode < 1.5) { float ph = uTime*0.045 + seed*6.2832; c = pathAt(TM*0.93) + LAT*aB.x + DIR*aB.y + vec3(0.0, aB.z, 0.0) + vec3(sin(ph)*2.4, sin(ph*1.3)*1.4, cos(ph*0.8)*2.4); a *= 0.82 + 0.18*sin(uTime*0.35 + seed*9.0); }
  else { float p = fract(uTime*0.55*aB.x + seed); c = LIP + LAT*aB.y + DIR*(0.3 + 1.3*p) + vec3(0.0, 0.15 + 1.1*p - 2.2*p*p, 0.0); sz *= 0.6 + 0.9*p; a *= sin(3.14159*p); }
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float r = seed*6.2832 + uTime*0.06*(mode > 0.5 && mode < 1.5 ? 1.0 : 0.0); vec2 q = vec2(position.x*cos(r) - position.y*sin(r), position.x*sin(r) + position.y*cos(r));
  vUv = uv; vA = a; gl_Position = projectionMatrix * viewMatrix * (modelMatrix * vec4(c, 1.0) + vec4((right*q.x + up*q.y)*sz, 0.0)); }`,
    fragmentShader: `uniform sampler2D uMap; varying vec2 vUv; varying float vA;
void main(){ vec4 t = texture2D(uMap, vUv); gl_FragColor = vec4(vec3(0.93, 0.95, 0.97), t.a*vA);
#include <colorspace_fragment>
}` });
  const mist = new T.InstancedMesh(geo, mistMat, N); mist.name = 'CF5_MIST'; mist.frustumCulled = false; mist.renderOrder = 3; group.add(mist);

  const lod = { near: 160, mid: 520, level: -1 };
  const api = { LIP, dir, lat, V0, TMAX, sheets, layers, mist, counts: { PLUME, COLUMN, LIPN }, lod,
    pathAt: (t) => pathAt(t), bottom: () => pathAt(TMAX),
    update(t, camera) {                                                    // distance LOD: plume always, column spray within 520 m, lip spray within 160 m
      if (!camera) return; const d = camera.position.distanceTo(LIP), lvl = d < lod.near ? 0 : d < lod.mid ? 1 : 2;
      if (lvl !== lod.level) { lod.level = lvl; mist.count = lvl === 0 ? N : lvl === 1 ? PLUME + COLUMN : PLUME; }
    },
    setVisible(v) { for (const m of sheets) m.visible = v; mist.visible = v; },
    triangles() { let n = 0; for (const m of sheets) n += m.geometry.index.count / 3; return n + mist.count * 2; } };
  if (params && params.get('cf-lod') === '0') lod.near = lod.mid = 1e9;
  return api;
}
