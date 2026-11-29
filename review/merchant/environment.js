// Extracted from the frozen p2a.js environment section by build.py.
import { dedupeMaterials, mergeByGroup, dequantizeKit } from './loader.js';
import { loadIsland } from './island.js';
import { FIX_DATA, fixFlags, cutDressing, openGates, removeRailProxies, cameraTransparent, addSigns, addGapProps } from './p3b-fixes.js';
export async function buildEnvironment(T,{scene,renderer,params,io,say}) {
const fetch = io.fetch;
const baseKit = io.glb('models/merchant-citadel-p2a-kit.glb');
baseKit.catch(() => {});
const opt = {matcache:true};
const look = {neutral:params.get('merchant-tone')==='neutral',exp:{value:.75},ao:{value:.8}};
const M4 = new T.Object3D().matrix.constructor;
const [sceneData, hfMeta, hfBuf] = await Promise.all([
  fetch('data/scene.json').then((r) => r.json()), fetch('data/heightfield.json').then((r) => r.json()), fetch('data/heightfield.bin').then((r) => r.arrayBuffer())]);
const hf = { ...hfMeta, data: new Uint8Array(hfBuf) };
const townHeightAt = (x, z) => { const n = -z, i = Math.floor((x - hf.x0) / hf.cell), j = Math.floor((n - hf.n0) / hf.cell); return i < 0 || j < 0 || i >= hf.nx || j >= hf.nn ? 0 : hf.data[j * hf.nx + i] * 0.01; };
const isl = await loadIsland(T, { townHeightAt, params, scene, say, io });     // P3-B: terrain support, collision and island visuals
const heightAt = isl ? isl.heightAt : townHeightAt;


say('loading the production kit (GLB)…');
const loader = { loadAsync: io.glb };
const t0 = performance.now();
const gltf = await baseKit;
const loadMs = performance.now() - t0;
const dequant = params.get('dequant') === '1' ? dequantizeKit(T, gltf.scene) : null;        // decode-at-load experiment (P2-B batch 4)
const kit = {}; gltf.scene.children.forEach((c) => { kit[c.name] = c; });
const matStats = opt.matcache ? dedupeMaterials(gltf.scene) : { before: 0, after: 0, saved: 0 };       // material cache: one object per distinct material
const aniso = renderer.capabilities.getMaxAnisotropy();
const materials = new Set(), textures = new Set(), geometries = new Set();
gltf.scene.traverse((o) => {
  if (!o.isMesh) return;
  geometries.add(o.geometry);
  { const g = o.geometry, a = g.attributes._ao || g.attributes._AO; if (a && !g.attributes.aoBaked) g.setAttribute('aoBaked', a); }
  for (const m of [].concat(o.material)) {
    materials.add(m);
    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) if (m[k]) { m[k].anisotropy = Math.min(8, aniso); textures.add(m[k]); }
    if (m.name.startsWith('CUS_cloth') || m.name.includes('cloth')) m.side = T.DoubleSide;     // single-surface custom cloth must show from below
  }
});

// P2-B batch 3: paving/stone grade. ?warm=r,g,b multiplies the colour of the two stone-paving materials (linear), default = no change; tuning aid for the browser-looks-blue finding.
for (const [par, nm] of [['warm', 'MI_UnevenBrick'], ['warmb', 'MI_Brick']]) { const w = (params.get(par) || '').split(',').map(Number); if (w.length === 3 && w.every(Number.isFinite)) for (const m of materials) if (m.name === nm) m.color.setRGB(w[0], w[1], w[2]); }
const world = new T.Group(); world.name = 'WORLD'; scene.add(world);
const placed = [];
for (const inst of sceneData.instances) {
  const src = kit[inst.node]; if (!src) { console.warn('missing node', inst.node); continue; }
  const o = src.clone(true); o.name = inst.id; o.position.set(inst.x, inst.y, inst.z); o.rotation.y = THREE_RAD(inst.ry); o.userData.inst = inst; o.userData.district = inst.district || 'D3';
  world.add(o); placed.push(o);
}
function THREE_RAD(d) { return d * Math.PI / 180; }
// ?town24=1 used to add performance surrogates for unbuilt buildings (batch 3: five, batch 4: two); with B15 and B16 built it adds nothing: existing kit nodes of similar size at their P1.4 sites,
// so the renderer sees a 24-building town. They have no collision and are not final architecture; used only by the merge-strategy measurements (P2-B batch 3).
for (const [k, node] of Object.entries(kit)) if (k.startsWith('DRESSING')) { const d = node.clone(true); d.name = k; d.userData.district = k.split('_')[1] || 'D3'; world.add(d); }
const FX = fixFlags(params), fixLog = { flags: FX };                  // P3-B batch 1 targeted corrections (p3b-fixes.js)
if (FX.rail) fixLog.rail_triangles_removed = cutDressing(world, FIX_DATA.rail.cutBox);
if (FX.signs) fixLog.signs_added = addSigns(T, kit, world, placed, FIX_DATA.signs.add);
for (const [key, list] of Object.entries(sceneData.tiles)) {          // paving: one InstancedMesh per tile type
  const src = kit['TILE_' + key]; if (!src) continue; let mesh = src; src.traverse((c) => { if (c.isMesh) mesh = c; });
  const im = new T.InstancedMesh(mesh.geometry, mesh.material, list.length); const m = new M4();
  list.forEach(([x, z, y], i) => { m.makeTranslation(x, y, z); im.setMatrixAt(i, m); });
  im.name = 'PAVING_' + key; im.receiveShadow = true; world.add(im);
}
const standin = null;                                                  // P2-A had a grey stand-in box here; the Exchange Hall is now built from kit modules
world.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.isInstancedMesh) o.castShadow = false; } });
const districtOf = (m) => { for (let o = m; o; o = o.parent) if (o.userData && o.userData.district) return o.userData.district; return 'D3'; };
const state = { mergeMode: 'none' };
const mergedSets = {};                                                 // lazily built: 'district' (production), 'scene' (comparison)
function setMerged(mode) {
  mode = mode === true ? 'district' : (mode === false || !mode || mode === '0' ? 'none' : mode);
  for (const m of Object.values(mergedSets)) m.visible = false;
  if (mode !== 'none') {
    if (!mergedSets[mode]) { const t = performance.now(); const cs = /^cell(\d+)$/.exec(mode); mergedSets[mode] = mergeByGroup(T, world, mode === 'scene' ? () => 'ALL' : districtOf, { name: 'MERGED_' + mode, cellSize: cs ? Number(cs[1]) : 0, quantize: params.get('qmerge') === '1' }); mergedSets[mode].userData.build_ms = performance.now() - t; scene.add(mergedSets[mode]); }
    mergedSets[mode].visible = true;
  }
  world.visible = mode === 'none'; state.mergeMode = mode;
}
// shadow frustum fitted to the built area (light space), map size from ?smap= (default 2048, see P2-B 05)

const worldBox = new T.Box3().setFromObject(world); 


// ------------------------------------------------------------------------------------------------ look: baked AO (indirect light only) and Khronos Neutral tone mapping
const NEUTRAL_GLSL = `vec3 p2Neutral(vec3 color){ const float startCompression = 0.8 - 0.04; const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b)); float offset = x < 0.08 ? x - 6.25 * x * x : 0.04; color -= offset;
  float peak = max(color.r, max(color.g, color.b)); if (peak < startCompression) return color;
  float d = 1.0 - startCompression; float newPeak = 1.0 - d * d / (peak + d - startCompression); color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0); return mix(color, vec3(newPeak), g); }`;
function patchMaterial(m, hasAo) {
  if (m.userData.p2aPatched) return; m.userData.p2aPatched = true;
  const key = 'p2a:' + (hasAo ? 'ao' : 'plain') + (look.neutral ? ':n' : ':a') + (m.userData.extraCompile ? ':x' + m.name + (m.userData.extraCompile.name || '') : '');
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uP2Exp = look.exp; shader.uniforms.uP2Ao = look.ao;
    let vs = shader.vertexShader, fs = shader.fragmentShader;
    if (hasAo) {
      vs = vs.replace('#include <common>', 'attribute float aoBaked;\nvarying float vAoB;\n#include <common>').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAoB = aoBaked;');
      fs = fs.replace('#include <common>', 'varying float vAoB;\nuniform float uP2Ao;\n#include <common>')
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{ float aoB = mix(1.0, vAoB, uP2Ao); reflectedLight.indirectDiffuse *= aoB; reflectedLight.indirectSpecular *= aoB; }');
    }
    if (look.neutral) fs = fs.replace('#include <common>', 'uniform float uP2Exp;\n' + NEUTRAL_GLSL + '\n#include <common>').replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = p2Neutral(gl_FragColor.rgb * uP2Exp);');
    shader.vertexShader = vs; shader.fragmentShader = fs;
    if (m.userData.extraCompile) m.userData.extraCompile(shader);                // P3-B: island terrain detail / water animation
  };
  m.customProgramCacheKey = () => key; m.needsUpdate = true;
}
function patchScene() {
  // A material can be shared by meshes with and without baked AO (paving tiles use the stone material of the buildings), so every mesh gets an
  // aoBaked attribute (1.0 = unoccluded where nothing was baked) and every standard material gets the same AO-capable program.
  scene.traverse((o) => {
    if (!o.isMesh) return; const g = o.geometry;
    if (!g.attributes.aoBaked) g.setAttribute('aoBaked', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
    for (const m of [].concat(o.material)) if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) patchMaterial(m, true);
  });
}

// ------------------------------------------------------------------------------------------------ collision proxies (same record format as the first island)
const obstacles = sceneData.collision.map((o) => ({ ...o }));
if (isl) obstacles.push(...isl.obstacles);
if (FX.rail) fixLog.rail_proxies_removed = removeRailProxies(obstacles, FIX_DATA.rail.removeBays);
if (FX.gates) fixLog.gates = openGates(world, obstacles);
if (FX.gap) fixLog.gap_props = addGapProps(T, isl, scene, obstacles);
const camGroups = { cloth: false, sign: false, pennant: false, balcony: true, roof: true, overhang: true, arch: true };   // camera-only groups: true = the camera collides with it
const camOff = new Set(params.get('postsblock') === '1' ? [] : ['post']);   // solid groups the camera ignores: thin posts (0.4-0.5 m) by default (P2-A closeout decision, see 01); ?postsblock=1 restores the P2-A behaviour
const lowPropTop = Number(params.get('lowprops') ?? 1.25);                 // batch 4: floor props whose top is at or below this height (m) are invisible to the camera (solid for the body as always); 0 = off
let walkObs = obstacles, camObs = obstacles;
function refreshObstacles() { walkObs = obstacles; camObs = obstacles.filter((o) => !(o.cameraOnly && o.group in camGroups && !camGroups[o.group]) && !camOff.has(o.group) && !(lowPropTop > 0 && o.group === 'prop' && !o.cameraOnly && o.minY === undefined && o.h <= lowPropTop) && !cameraTransparent(o, FX)); }
refreshObstacles();

setMerged('cell30');
patchScene();
return {scene, world, isl, heightAt, sceneData, worldBox, patchScene, obstacles, refreshObstacles, camOff,
  get walkObs(){return walkObs;}, get camObs(){return camObs;}};
}
