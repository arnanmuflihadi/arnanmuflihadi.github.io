// Merchant Citadel P3-B batch 5 (WP-C): distance detail tier for the merged town. Preview-side; scene.json, the kit GLB and every building stay unchanged.
// Measured (doc 04): the merged town (377 meshes = 63 materials x 30 m cells, 641k triangles) is 55-80 % of the draw calls at every benchmark camera, while the
// vegetation already has distance LOD, frustum culling and 32 m cells (batches 2-4). The town had no distance management at all.
// Rule: meshes whose material is small furnishing detail (signs, produce, wicker, table cloth, small metal / wood props, vines, ornaments)
// are hidden when the camera is farther than FAR metres from the cell (sphere distance). Building shells, roofs, trims, windows and the interiors seen through them
// (a first version hid TMP_interior and changed the window read from the air: removed), paving, cloth awnings, banners and guild colours are never touched. `?tlod=0` disables it, `?tlod=<m>` changes the distance (default 85 m). Checked every 0.25 s or after 2 m of camera travel.
export function installTownLod(T, P, { params } = {}) {
  const FAR = Number(params.get('tlod') ?? 85), report = { far: FAR, meshes: 0, detail: 0, hidden: 0, updates: 0, ms: 0 };
  const root = P.scene.children.find((c) => /^MERGED_/.test(c.name)); if (!root || !(FAR > 0)) return report;
  const DETAIL = /^(CUS_sign|foods|vegetables|Wicker|table-cloth|fabric|MI_Page|Metal0\d\d|Wood0\d\d|wood0\d\d|MI_Vine|MI_MetalOrnaments)/;
  const list = []; const v = new T.Vector3();
  root.traverse((o) => { if (!o.isMesh) return; report.meshes++; const mats = [].concat(o.material); if (!mats.every((m) => DETAIL.test(m.name || ''))) return;
    o.geometry.computeBoundingSphere(); const s = o.geometry.boundingSphere; o.updateMatrixWorld(true); v.copy(s.center).applyMatrix4(o.matrixWorld); list.push({ o, x: v.x, y: v.y, z: v.z, r: s.radius, was: o.visible }); });
  report.detail = list.length; let lx = 1e9, ly = 1e9, lz = 1e9, lt = -1e9;
  function update(t, camera) {
    if (!camera) return; const c = camera.position; if (t - lt < 0.25 && Math.abs(c.x - lx) + Math.abs(c.y - ly) + Math.abs(c.z - lz) < 2) return;
    const t0 = performance.now(); lt = t; lx = c.x; ly = c.y; lz = c.z; let hid = 0;
    for (const e of list) { const far = Math.hypot(e.x - c.x, e.y - c.y, e.z - c.z) - e.r > FAR; e.o.visible = e.was && !far; if (far) hid++; }
    report.hidden = hid; report.updates++; report.ms += performance.now() - t0;
  }
  // driven from the island tick (called once per rendered frame with the render camera)
  const isl = P.isl; if (isl && isl.tick) { const tick = isl.tick.bind(isl); isl.tick = (t, camera) => { tick(t, camera); update(t, camera); }; }
  report.update = update; report.restore = () => { for (const e of list) e.o.visible = e.was; };
  return report;
}
