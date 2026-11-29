// Merchant Citadel Q2: quest objects in the world, visit areas, NPC hand props and one seated NPC.
// Quest objects sit on existing reachable props (data/rpg/world.json); the few that need a visible thing get a small authored mesh (papers,
// book, tally board) whose height is measured on the real scenery with a downward ray at install. Nothing here changes collision.
import { useObject, objectAvailable } from './objects.js';
export function installWorld(T, P, { world, quests, engine, pop }) {
  const group = new T.Group(); group.name = 'RPG_WORLD'; P.scene.add(group);
  const H = (x, z) => P.heightAt(x, z);
  const report = { objects: [], props: [], seats: [] };

  // ---------------------------------------------------------------- small procedural textures (paper with ink lines, planks, chalk board)
  const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; };
  const paperTex = canvasTex(128, 160, (g, w, h) => { g.fillStyle = '#efe3c4'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(70,45,20,.55)'; g.lineWidth = 2; for (let y = 22; y < h - 12; y += 11) { g.beginPath(); g.moveTo(12, y); g.lineTo(12 + (w - 30) * (0.55 + 0.45 * ((y * 7) % 10) / 10), y); g.stroke(); } g.fillStyle = 'rgba(120,30,30,.8)'; g.beginPath(); g.arc(w - 26, h - 24, 9, 0, Math.PI * 2); g.fill(); });
  const plankTex = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#8b6a43'; g.fillRect(0, 0, w, h); for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#7d5d3a' : '#94724a'; g.fillRect(0, i * 32 + 2, w, 28); } g.strokeStyle = '#4e3822'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4); g.beginPath(); g.moveTo(4, 4); g.lineTo(w - 4, h - 4); g.stroke(); });
  const boardTex = canvasTex(160, 120, (g, w, h) => { g.fillStyle = '#2c3430'; g.fillRect(0, 0, w, h); g.strokeStyle = '#6b4f2e'; g.lineWidth = 10; g.strokeRect(0, 0, w, h); g.strokeStyle = 'rgba(235,235,225,.85)'; g.lineWidth = 2; for (let r = 0; r < 5; r++) for (let k = 0; k < 4 + (r * 3) % 4; k++) { const x = 20 + k * 9 + (k > 3 ? 8 : 0), y = 22 + r * 18; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 1, y + 11); g.stroke(); } });
  const std = (o) => new T.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  const M = { paper: std({ map: paperTex, roughness: 0.95 }), brass: std({ color: 0xb08a3c, metalness: 0.7, roughness: 0.35 }), cover: std({ color: 0x5e2626 }), pages: std({ color: 0xece0c0 }),
    plank: std({ map: plankTex }), board: std({ map: boardTex }), wood: std({ color: 0x6a4b2c }), sack: std({ map: canvasTex(64, 64, (g2, w, h) => { g2.fillStyle = '#b98f46'; g2.fillRect(0, 0, w, h); g2.strokeStyle = 'rgba(80,55,20,.35)'; for (let i = 0; i < w; i += 4) { g2.beginPath(); g2.moveTo(i, 0); g2.lineTo(i, h); g2.stroke(); g2.beginPath(); g2.moveTo(0, i); g2.lineTo(w, i); g2.stroke(); } }), roughness: 1 }), iron: std({ color: 0x3b3d40, metalness: 0.6, roughness: 0.45 }), handle: std({ color: 0x7a5534 }) };

  function meshFor(kind) {
    const g = new T.Group();
    if (kind === 'papers') {
      for (let i = 0; i < 3; i++) { const p = new T.Mesh(new T.PlaneGeometry(0.21, 0.29), M.paper); p.rotation.x = -Math.PI / 2; p.rotation.z = (i - 1) * 0.12; p.position.set((i - 1) * 0.03, 0.004 + i * 0.002, (i - 1) * 0.02); g.add(p); }
      const w = new T.Mesh(new T.CylinderGeometry(0.035, 0.04, 0.05, 12), M.brass); w.position.set(0.02, 0.03, -0.02); g.add(w);
    } else if (kind === 'book') {
      const c = new T.Mesh(new T.BoxGeometry(0.42, 0.03, 0.3), M.cover); c.position.y = 0.015; g.add(c);
      const pg = new T.Mesh(new T.BoxGeometry(0.4, 0.012, 0.28), M.pages); pg.position.y = 0.036; g.add(pg);
      const line = new T.Mesh(new T.PlaneGeometry(0.17, 0.24), M.paper); line.rotation.x = -Math.PI / 2; line.position.set(0.1, 0.043, 0); g.add(line);
      const quill = new T.Mesh(new T.CylinderGeometry(0.004, 0.006, 0.22, 6), M.handle); quill.rotation.z = Math.PI / 2; quill.rotation.y = 0.5; quill.position.set(-0.05, 0.05, 0.12); g.add(quill);
    } else if (kind === 'sluice') {                                                            // Q3-C: a sluice board in a stone frame, a clay pipe mouth behind, ferns over it
      const stone = std({ color: 0x7f7b70, roughness: 0.95 }), clay = std({ color: 0x8e5a3a }), fern = std({ color: 0x3f6b34, side: T.DoubleSide, roughness: 0.9 });
      for (const sx of [-0.42, 0.42]) { const post = new T.Mesh(new T.BoxGeometry(0.16, 0.7, 0.2), stone); post.position.set(sx, 0.2, 0); g.add(post); }
      const lintel = new T.Mesh(new T.BoxGeometry(1.0, 0.14, 0.22), stone); lintel.position.y = 0.6; g.add(lintel);
      const board = new T.Mesh(new T.BoxGeometry(0.68, 0.42, 0.05), M.plank); board.position.set(0, 0.32, 0.02); board.rotation.x = -0.08; g.add(board);
      const pipe = new T.Mesh(new T.CylinderGeometry(0.11, 0.11, 0.5, 10, 1, true), clay); pipe.rotation.x = Math.PI / 2; pipe.position.set(0.0, 0.08, -0.32); g.add(pipe);
      for (let i = 0; i < 3; i++) { const f = new T.Mesh(new T.PlaneGeometry(0.42, 0.66), fern); f.position.set(-0.36 + i * 0.36, 0.55, 0.08); f.rotation.set(-0.75 - i * 0.1, (i - 1) * 0.35, 0); g.add(f); }
    } else if (kind === 'vent') {
      const cap = new T.Mesh(new T.CylinderGeometry(0.26, 0.32, 0.14, 9), std({ color: 0x8a867a, roughness: 0.95 })); cap.position.y = 0.05; g.add(cap);
      const hole = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.02, 8), std({ color: 0x2a2622 })); hole.position.y = 0.125; g.add(hole);
    } else if (kind === 'rack') {                                                              // a three-shelf drying rack (trays appear when the samples are set out)
      for (const [sx, sz] of [[-0.7, -0.28], [0.7, -0.28], [-0.7, 0.28], [0.7, 0.28]]) { const leg = new T.Mesh(new T.BoxGeometry(0.06, 1.5, 0.06), M.wood); leg.position.set(sx, 0.75, sz); g.add(leg); }
      for (const y of [0.45, 0.85, 1.25]) { const shelf = new T.Mesh(new T.BoxGeometry(1.46, 0.03, 0.56), M.plank); shelf.position.set(0, y, 0); g.add(shelf); }
    } else if (kind === 'board') {
      const post = new T.Mesh(new T.BoxGeometry(0.09, 1.55, 0.09), M.wood); post.position.y = 0.775; g.add(post);
      const b = new T.Mesh(new T.BoxGeometry(0.62, 0.46, 0.04), M.board); b.position.set(0, 1.32, 0.07); g.add(b);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }
  // height of the surface under (x, z): first hit of a downward ray on the scenery (world / merged sets / sky quay), else ground + fallback
  const ray = new T.Raycaster(); const v = (x, y, z) => new T.Vector3(x, y, z);
  const scenery = () => P.scene.children.filter((o) => o.visible && o !== group && o !== pop?.group && o !== P.character.root && !/NPC|WILD|RPG/.test(o.name) && !o.isLight);
  function surfaceTop(x, z, fallback) {
    const g0 = H(x, z); ray.set(v(x, g0 + 2.2, z), v(0, -1, 0)); ray.far = 2.6;
    const hits = ray.intersectObjects(scenery(), true).filter((h) => h.object.isMesh && !h.object.isInstancedMesh);
    const near = hits.filter((h) => Math.abs(h.point.y - g0 - fallback) < 0.3).sort((p, q) => q.point.y - p.point.y)[0];   // the top surface nearest the authored height (not a scale pan or a lamp above it)
    return near ? near.point.y : g0 + fallback;
  }

  // ---------------------------------------------------------------- quest objects
  const objects = new Map();
  for (const d of world.objects) {
    const x = d.at[0], z = -d.at[1], g0 = H(x, z);
    const top = d.mesh && !['board', 'sluice', 'vent', 'rack'].includes(d.mesh) ? surfaceTop(x, z, d.top) : g0 + (d.top || 0);   // ground-standing meshes sit on the terrain
    const lift = { board: 1.3, sluice: 0.45, vent: 0.2, rack: 0.9 }[d.mesh] ?? (d.mesh ? 0.05 : 0);
    const o = { def: d, id: d.id, name: d.name, verb: d.verb, r: d.r || 2, pos: new T.Vector3(x, top + lift, z), mesh: null };
    if (d.mesh) { o.mesh = meshFor(d.mesh); o.mesh.position.set(x, top, z); o.mesh.rotation.y = d.yaw || 0; o.mesh.name = 'RPG:' + d.id; group.add(o.mesh); }
    objects.set(d.id, o); report.objects.push({ id: d.id, top: +(top - g0).toFixed(3), ground: +g0.toFixed(3) });
  }
  function available(o) { return objectAvailable(engine, o.id, o.def); }
  function use(id) { const o = objects.get(id); if (!o) return null; const r = useObject(engine, o.def); sync(); return r; }   // first matching use (rpg/objects.js)
  function sync() { for (const o of objects.values()) if (o.mesh) o.mesh.visible = !!o.def.always || available(o); }   // Q3-C: `always` = scenery that is usable later (the drying rack)
  sync();

  // ---------------------------------------------------------------- visit areas (plan circles), checked a few times a second
  const areas = (quests.areas || []).map((a) => ({ ...a, inside: false }));
  function updateAreas() { const p = P.character.root.position; for (const a of areas) { const inn = Math.hypot(p.x - a.at[0], p.z + a.at[1]) < a.r; if (inn && !a.inside) engine.emit('visit', { area: a.id }); a.inside = inn; } }

  // ---------------------------------------------------------------- NPC hand props: crates and sacks between both hands while carrying, small tools in one hand
  const byId = new Map((pop?.npcs || []).map((n) => [n.spec.id, n]));
  const propMesh = (kind) => {
    const g = new T.Group(); let m;
    if (kind === 'crate') { m = new T.Mesh(new T.BoxGeometry(0.46, 0.34, 0.36), M.plank); g.add(m); }
    else if (kind === 'sack') {                                                                // a grain sack carried across the forearms: lumpy, lying sideways, tied at one end
      m = new T.Mesh(new T.SphereGeometry(0.16, 7, 5), M.sack); m.scale.set(1.45, 0.78, 0.8); g.add(m);
      const neck = new T.Mesh(new T.ConeGeometry(0.075, 0.13, 6), M.sack); neck.rotation.z = Math.PI / 2; neck.position.x = 0.27; g.add(neck);
      const tie = new T.Mesh(new T.TorusGeometry(0.04, 0.012, 4, 8), M.handle); tie.rotation.y = Math.PI / 2; tie.position.x = 0.25; g.add(tie); }
    else if (kind === 'ledger') { m = new T.Mesh(new T.BoxGeometry(0.03, 0.26, 0.2), M.cover); g.add(m); }
    else if (kind === 'hammer') { const h = new T.Mesh(new T.CylinderGeometry(0.014, 0.016, 0.34, 6), M.handle); h.position.y = 0.06; g.add(h); const hd = new T.Mesh(new T.BoxGeometry(0.11, 0.05, 0.05), M.iron); hd.position.y = 0.22; g.add(hd); }
    else if (kind === 'sickle') { const h = new T.Mesh(new T.CylinderGeometry(0.013, 0.015, 0.16, 6), M.handle); g.add(h); const b = new T.Mesh(new T.TorusGeometry(0.1, 0.01, 4, 10, Math.PI * 1.1), M.iron); b.position.set(0.09, 0.08, 0); g.add(b); }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } }); return g;
  };
  const props = [];
  for (const d of world.npcProps || []) {
    const n = byId.get(d.npc); if (!n) { report.props.push({ npc: d.npc, ok: false, why: 'no such NPC' }); continue; }
    const bones = {}; n.model.traverse((b) => { if (b.isBone && /^hand_[lr]$/.test(b.name)) bones[b.name] = b; });
    if (!bones.hand_l || !bones.hand_r) { report.props.push({ npc: d.npc, ok: false, why: 'no hand bones' }); continue; }
    const mesh = propMesh(d.prop); mesh.visible = false; mesh.name = 'RPG_PROP:' + d.npc;
    if (d.mode === 'hand') {                                                                 // metric size whatever the rig's unit scale: undo the bone's world scale
      n.model.updateMatrixWorld(true); const ws = new T.Vector3(); bones[d.hand].getWorldScale(ws); const k = 1 / (ws.x || 1);
      mesh.scale.setScalar(k); mesh.position.set(...(d.offset || [0, 0.08, 0]).map((q) => q * k)); if (d.rot) mesh.rotation.set(...d.rot); bones[d.hand].add(mesh); }
    else group.add(mesh);
    props.push({ d, n, mesh, bones }); report.props.push({ npc: d.npc, prop: d.prop, mode: d.mode, ok: true });
  }
  const a = new T.Vector3(), b = new T.Vector3();
  function carrying(n) {
    const act = n.cur && n.actions[n.cur]; const f = act ? act.time / Math.max(0.01, act.getClip().duration) : 0;
    if (n.cur === 'Walk_Carry_Loop') return true;
    if (n.cur === 'PickUp_Table') return f > 0.55;                                              // the crate appears as the hands close on it
    if (n.cur === 'Interact') return n.mode === 'act' && f < 0.35 && n.prevCarry;               // and is set down early in the hand-off
    return false;
  }
  function updateProps() {
    for (const p of props) {
      const n = p.n, show = n.root.visible && n.tier === 0 && (p.d.mode === 'hand' ? !(p.d.npc === 'mira' && n.cur === 'Interact') : carrying(n));
      if (p.d.mode !== 'hand') n.prevCarry = show || (n.cur === 'Walk_Carry_Loop');
      p.mesh.visible = show; if (!show || p.d.mode === 'hand') continue;
      p.bones.hand_l.getWorldPosition(a); p.bones.hand_r.getWorldPosition(b);
      p.mesh.position.copy(a).add(b).multiplyScalar(0.5); p.mesh.position.y += p.d.prop === 'sack' ? 0.06 : 0.02;
      p.mesh.rotation.set(0, n.yaw, 0);
      if (p.d.prop === 'crate') { const span = a.distanceTo(b); p.mesh.scale.setScalar(Math.max(0.75, Math.min(1.1, span / 0.5))); }   // keep the crate between the palms
    }
  }

  // ---------------------------------------------------------------- one seated NPC (workstation / sitting test with an existing clip)
  for (const s of world.seats || []) {
    const n = byId.get(s.npc); if (!n || !(pop.clips || []).includes(s.clip)) { report.seats.push({ npc: s.npc, ok: false, why: !n ? 'no such NPC' : 'no clip ' + s.clip }); continue; }
    const x = s.at[0], z = -s.at[1];
    n.steps = [{ at: [x, s.at[1]], face: s.face, clip: s.clip, dur: [1e9, 1e9] }]; n.legs = [[[x, s.at[1]]]]; n.step = 0; n.from = 0; n.mode = 'act'; n.timer = 1e9;
    n.pos.set(x, H(x, z), z); n.yaw = n.wantYaw = Math.atan2(s.face[0] - x, -s.face[1] - z); n.root.position.copy(n.pos); n.root.rotation.y = n.yaw; n.cur = null; pop.play(n, s.clip, 0);
    n.seated = true; report.seats.push({ npc: s.npc, ok: true, clip: s.clip });
  }
  P.patchScene();                                                                          // same tone mapping / AO programs as the town
  return { group, objects, use, available, sync, updateAreas, updateProps, props, areas, report };
}
