// Merchant Citadel Q3-C: lasting world consequences of the storyline, derived from the save (spec: q3-design/07-ui-audio-npc-world.md).
// Everything here is recomputed from the engine state on load and after every quest event: nothing runs per frame, nothing is stored apart
// from the save, and no approved building, terrain, collision or camera box changes. Small authored props only (boards, a trough, trays).
//   Part 1 verdict  -> flour price board at Gondo's stall: 8 (expose) / 9 (settle) / 11 (porters) keping
//   Q04 completed   -> the same board carries "Weights tested at the Weighhouse"
//   remedy          -> weighhouse: "One scale, one truth" board at the Weighhouse; drystore: "Flour waits under cover" board at the cargo shed
//   Q06 sluice open -> the berth's barge-washing trough runs dry; Ratna harvests instead of carrying water
//   Q06 rack set    -> flour and tea trays on the Tea House drying rack
export const LAYOUT = {
  priceBoard: { at: [2.6, 31.9], yaw: -Math.PI * 0.5 },         // beside Gondo's stall (B09), facing the bazaar street (west)
  scaleBoard: { at: [-12.8, -36.7], yaw: 0 },                   // against the Quay Office, east of the inspection table
  dryBoard: { at: [18.6, -55.2], yaw: -Math.PI * 0.5 },         // at the cargo shed
  trough: { at: [11.6, -64.6], yaw: Math.PI * 0.5, w: 2.2, d: 0.7 },   // on the berth by the moored barge, clear of the mooring tower's door
};

export function installWorldState(T, P, { engine, pop, wo }) {
  const group = new T.Group(); group.name = 'RPG_WORLDSTATE'; P.scene.add(group);
  const H = (x, n) => P.heightAt(x, -n);
  const std = (o) => new T.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  const wood = std({ color: 0x6a4b2c }), stone = std({ color: 0x5f5a52, roughness: 0.95 }), water = std({ color: 0x5f8fa3, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 }), damp = std({ color: 0x4a4238, roughness: 1 }), rim = std({ color: 0x5b3f25 });

  // ---------------------------------------------------------------- notice boards with canvas text (one texture each, redrawn on change)
  function board(name, { at, yaw }) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 192; const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace;
    const g = new T.Group(); g.name = 'RPG_WS:' + name;
    for (const sx of [-0.36, 0.36]) { const post = new T.Mesh(new T.BoxGeometry(0.08, 1.7, 0.08), wood); post.position.set(sx, 0.85, 0); g.add(post); }
    const panel = new T.Mesh(new T.BoxGeometry(0.84, 0.63, 0.04), wood); panel.position.y = 1.32; g.add(panel);
    const text = new T.Mesh(new T.PlaneGeometry(0.78, 0.57), std({ map: tex, roughness: 0.9 })); text.position.set(0, 1.32, 0.022); g.add(text);
    g.position.set(at[0], H(at[0], at[1]), -at[1]); g.rotation.y = yaw; g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(g);
    let last = '';
    return { g, draw(lines) {
      const key = JSON.stringify(lines); if (key === last) return; last = key;
      const x = c.getContext('2d'); x.fillStyle = '#efe2c2'; x.fillRect(0, 0, 256, 192); x.strokeStyle = '#6b4f2e'; x.lineWidth = 8; x.strokeRect(4, 4, 248, 184);
      x.fillStyle = '#2d241a'; x.textAlign = 'center';
      let y = 44; for (const l of lines) { x.font = `${l.b ? 'bold ' : ''}${l.s || 22}px Georgia`; x.fillStyle = l.c || '#2d241a'; x.fillText(l.t, 128, y); y += (l.s || 22) + 12; }
      tex.needsUpdate = true; } };
  }
  const price = board('price', LAYOUT.priceBoard), scale = board('scale', LAYOUT.scaleBoard), dry = board('dry', LAYOUT.dryBoard);

  // ---------------------------------------------------------------- the barge-washing trough (stone basin; water hidden when the sluice is open)
  const T0 = LAYOUT.trough, tg = new T.Group(); tg.name = 'RPG_WS:trough';
  const tb = new T.Mesh(new T.BoxGeometry(T0.w, 0.12, T0.d), stone); tb.position.y = 0.06; tg.add(tb);
  for (const [w, d, x, z] of [[T0.w, 0.1, 0, -T0.d / 2 + 0.05], [T0.w, 0.1, 0, T0.d / 2 - 0.05], [0.1, T0.d, -T0.w / 2 + 0.05, 0], [0.1, T0.d, T0.w / 2 - 0.05, 0]]) { const s = new T.Mesh(new T.BoxGeometry(w, 0.5, d), stone); s.position.set(x, 0.25, z); tg.add(s); }
  for (const z of [-T0.d / 2 + 0.05, T0.d / 2 - 0.05]) { const r = new T.Mesh(new T.BoxGeometry(T0.w + 0.04, 0.05, 0.14), rim); r.position.set(0, 0.52, z); tg.add(r); }
  const pipe = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.6, 8), std({ color: 0x8e5a3a })); pipe.rotation.z = Math.PI / 2; pipe.position.set(-T0.w / 2 - 0.2, 0.55, 0); tg.add(pipe);
  const surf = new T.Mesh(new T.BoxGeometry(T0.w - 0.2, 0.02, T0.d - 0.2), water); surf.position.y = 0.4; tg.add(surf);
  const bed = new T.Mesh(new T.BoxGeometry(T0.w - 0.2, 0.01, T0.d - 0.2), damp); bed.position.y = 0.125; tg.add(bed);
  tg.position.set(T0.at[0], H(T0.at[0], T0.at[1]), -T0.at[1]); tg.rotation.y = T0.yaw; tg.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); group.add(tg);

  // ---------------------------------------------------------------- trays on the drying rack
  const rack = wo.objects.get('mc.obj.rack'), trays = new T.Group(); trays.name = 'RPG_WS:trays';
  if (rack?.mesh) {
    const tray = std({ color: 0x8a6440 }), flour = std({ color: 0xe9dfc8, roughness: 1 }), tea = std({ color: 0x5d6a2f, roughness: 0.95 });
    for (const [x, m] of [[-0.36, flour], [0.36, tea]]) { const t = new T.Mesh(new T.BoxGeometry(0.62, 0.03, 0.46), tray); t.position.set(x, 0.88, 0); trays.add(t); const f = new T.Mesh(new T.BoxGeometry(0.56, 0.025, 0.4), m); f.position.set(x, 0.905, 0); trays.add(f); }
    rack.mesh.add(trays);
  }

  // ---------------------------------------------------------------- Ratna's work: carrying water while the terraces are dry, harvesting once the sluice is open
  const ratna = pop?.npcs.find((n) => n.spec.id === 'ratna');
  const ratnaBase = ratna ? ratna.steps.map((s) => s.clip) : [];

  const report = { applied: 0, last: null };
  function apply() {
    const S = engine.state, D = S.decisions, F = S.flags, done = (q) => S.quests[q]?.state === 'completed';
    const verdict = done('mc.q03.guilds-verdict') ? D['mc.q03.verdict'] : null;
    const kep = { expose: 8, settle: 9, porters: 11 }[verdict];
    price.g.visible = !!kep && !price.g.userData.far;
    if (kep) price.draw([{ t: "GONDO'S PROVISIONS", s: 17, b: true }, { t: `Flour · ${kep} keping`, s: 26, b: true, c: kep > 8 ? '#7a2b2b' : '#2d241a' }, done('mc.q04.honest-iron') ? { t: 'Weights tested at the Weighhouse', s: 15, c: '#2f5d4a' } : { t: verdict === 'expose' ? 'Fined at the Market Cross' : verdict === 'settle' ? 'By order of the guild' : 'Price as the guild allows', s: 15 }]);
    const remedy = done('mc.q03.guilds-verdict') ? D['mc.q03.remedy'] : null;
    scale.g.visible = remedy === 'weighhouse' && !scale.g.userData.far; if (remedy === 'weighhouse') scale.draw([{ t: 'WEIGHHOUSE', s: 17, b: true }, { t: 'One scale,', s: 26, b: true }, { t: 'one truth.', s: 26, b: true }]);
    dry.g.visible = remedy === 'drystore' && !dry.g.userData.far; if (remedy === 'drystore') dry.draw([{ t: 'CARGO SHED', s: 17, b: true }, { t: 'Flour waits', s: 24, b: true }, { t: 'under cover,', s: 24, b: true }, { t: 'off the trough.', s: 18 }]);
    const open = !!F['mc.flag.sluice-open'];
    surf.visible = !open; tg.visible = !tg.userData.far;
    if (ratna) ratna.steps.forEach((s, i) => { if (ratnaBase[i] === 'Farm_Harvest') s.clip = open ? 'Farm_Harvest' : 'Farm_Watering'; });
    trays.visible = !!F['mc.flag.rack-set'];
    report.applied++; report.last = { kep, remedy, open, rack: trays.visible };
  }
  // distance culling: these props (and the Part 2 world objects: sluice, vent stones, drying rack) are not drawn beyond 45 m
  const P2OBJ = ['mc.obj.sluice', 'mc.obj.vent1', 'mc.obj.vent2', 'mc.obj.vent3', 'mc.obj.rack'].map((id) => wo.objects.get(id)).filter((o) => o?.mesh);
  const own = [price.g, scale.g, dry.g, tg]; const me = P.character.root.position; let fr = 0;
  const near = (o) => Math.hypot(o.position.x - me.x, o.position.z - me.z) < 45;
  const cullOwn = () => { for (const g of own) g.userData.far = !near(g); group.children.forEach((g) => { if (g.userData.far) g.visible = false; }); };
  const isl = P.isl, tick = isl.tick.bind(isl);
  isl.tick = (t, camera) => { tick(t, camera); if (++fr % 20) return;
    for (const o of P2OBJ) o.mesh.visible = (!!o.def.always || wo.available(o)) && near(o.mesh);
    for (const g of own) { const f = !near(g); if (f !== !!g.userData.far) { g.userData.far = f; apply(); } } };
  cullOwn(); apply();
  return { apply, report, group, LAYOUT };
}
