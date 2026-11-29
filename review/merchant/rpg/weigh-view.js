// Merchant Citadel Q3-B: the weighing station in the world (browser side of rpg/weigh.js). Behind ?q3=1 during Q3-B.
//   Model: models/q3-balance.glb, the CC0 Avramania market scale split into Base / Beam / PanL / PanR and levelled in Blender
//   (docs/planning/merchant-citadel/q3b/blender/split_balance.py). A brass pointer and index arc are added here; counter weights are small
//   instanced-style meshes. Nothing here changes collision, terrain, NPCs or the chase camera code: during a session the camera is eased to a
//   fixed station framing on top of the existing follow update, and handed back on leave.
//   One E key: the station is an ordinary interaction target (object priority). While a session is open the interaction controller is
//   blocked, like a dialogue.
import { createBalance, weighingIndex } from './weigh.js';

const CSS = `
.rpg-weigh{position:fixed;inset:16px 16px 16px auto;margin:0;width:min(360px,calc(100vw - 32px));max-height:calc(100vh - 32px);border:0;padding:0;background:transparent;color:var(--ink);overflow:visible}
.rpg-weigh::backdrop{background:transparent}
.rpg-weigh .rpg-card{display:grid;gap:10px;padding:14px 16px 12px;max-height:calc(100vh - 32px);overflow:auto;box-sizing:border-box}
.rpg-weigh h2{margin:0;font:700 19px/1.2 Georgia,serif}.rpg-weigh .sub{color:var(--ink2);font-size:12.5px;margin-top:2px}
.rpg-weigh h3{margin:0 0 5px;font:600 11px system-ui;letter-spacing:.08em;text-transform:uppercase;color:var(--ink2)}
.rpg-weigh .items{display:grid;gap:5px}
.rpg-weigh .items button,.rpg-weigh .wts button,.rpg-weigh .act button,.rpg-weigh .sets button{all:unset;box-sizing:border-box;cursor:pointer;min-height:44px;border-radius:8px;border:1px solid rgba(107,81,52,.3);background:rgba(255,255,255,.42);color:var(--ink);padding:6px 10px;display:flex;align-items:center;gap:8px}
.rpg-weigh button:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
.rpg-weigh .items button[aria-pressed=true],.rpg-weigh .sets button[aria-pressed=true]{background:var(--teal);color:#fff;border-color:var(--teal2)}
.rpg-weigh .items small{display:block;color:inherit;opacity:.75;font-size:11.5px}
.rpg-weigh .wts{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px}
.rpg-weigh .wts button{flex-direction:column;justify-content:center;gap:0;padding:4px 2px;text-align:center;font:600 13px system-ui}
.rpg-weigh .wts button kbd{font:600 10px system-ui;opacity:.6}
.rpg-weigh .wts button[aria-pressed=true]{background:#b5873a;color:#fff;border-color:#8a6427}
.rpg-weigh .sets{display:flex;gap:5px;flex-wrap:wrap}.rpg-weigh .sets button{min-height:36px;font-size:12.5px}
.rpg-weigh .read{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;align-items:baseline;background:rgba(255,255,255,.5);border:1px solid rgba(107,81,52,.25);border-radius:9px;padding:9px 12px}
.rpg-weigh .read .big{font:700 22px Georgia,serif}.rpg-weigh .read .st{font-weight:600}.rpg-weigh .read .st.ok{color:var(--teal2)}
.rpg-weigh .read .gap{grid-column:1/-1;color:var(--ink2);font-size:12.5px}
.rpg-weigh .act{display:flex;gap:6px}.rpg-weigh .act button{flex:1;justify-content:center;font-weight:600}
.rpg-weigh .act .rec{background:var(--teal);color:#fff;border-color:var(--teal2)}.rpg-weigh .act .rec[aria-disabled=true]{opacity:.45;cursor:not-allowed}
.rpg-weigh .foot{color:var(--ink2);font-size:11.5px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
.rpg-weigh label{display:flex;gap:6px;align-items:center;font-size:12px;color:var(--ink2);cursor:pointer}
.rpg-weigh .note{font-size:12px;color:var(--ink2);font-style:italic;margin:0}
@media (max-width:640px){.rpg-weigh .read{order:-1}.rpg-weigh{inset:auto 8px 8px 8px;width:auto;max-height:58vh}.rpg-weigh .rpg-card{max-height:58vh;padding:10px 12px}.rpg-weigh h2{font-size:16px}.rpg-weigh .foot{display:none}}
`;

export async function installWeighing(T, P, { engine, weighing, ui, interact, lockOut, lockBack, params, log }) {
  const index = weighingIndex(weighing);
  const style = document.createElement('style'); style.textContent = CSS; P.uiRoot.append(style);
  const gltf = await P.io.glb('models/q3-balance.glb');
  const src = Object.fromEntries(['Base', 'Beam', 'PanL', 'PanR'].map((n) => [n, gltf.scene.getObjectByName(n)]));
  const brass = new T.MeshStandardMaterial({ color: 0xb8903f, metalness: 0.75, roughness: 0.32 });
  const iron = new T.MeshStandardMaterial({ color: 0x2f3134, metalness: 0.55, roughness: 0.5 });
  const sackM = new T.MeshStandardMaterial({ color: 0xcdb27a, roughness: 1 });
  const teaM = new T.MeshStandardMaterial({ color: 0x5d6a2f, roughness: 0.95 }), trayM = new T.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.8 });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const settings = loadSettings(P.settings);

  // ---------------------------------------------------------------- stations: model on the bench, measured with a downward ray
  const ray = new T.Raycaster();
  const scenery = () => P.scene.children.filter((o) => o.visible && !/NPC|WILD|RPG|Q3/.test(o.name) && o !== P.character.root && !o.isLight);
  function benchTop(x, z) {
    const g0 = P.heightAt(x, z); ray.set(new T.Vector3(x, g0 + 2.0, z), new T.Vector3(0, -1, 0)); ray.far = 2.4;
    const hits = ray.intersectObjects(scenery(), true).filter((h) => h.object.isMesh && h.point.y < g0 + 1.3 && h.point.y > g0 + 0.3).sort((a, b) => b.point.y - a.point.y);
    return { y: hits.length ? hits[0].point.y : g0 + 0.9, ground: g0, hit: hits.length ? hits[0].object.name || hits[0].object.parent?.name : null };
  }
  const stations = [];
  for (const def of weighing.stations) {
    const x = def.at[0], z = -def.at[1], top = benchTop(x, z), s = def.scale || 1.5;
    const g = new T.Group(); g.name = 'Q3:' + def.id; g.position.set(x, top.y, z); g.rotation.y = def.yaw || 0; g.scale.setScalar(s);
    const base = src.Base.clone(), beam = src.Beam.clone(), panL = src.PanL.clone(), panR = src.PanR.clone();
    for (const m of [base, beam, panL, panR]) { m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); g.add(m); }
    const hookL = panL.position.clone(), hookR = panR.position.clone(), pivot = beam.position.clone();
    const needle = new T.Mesh(new T.BoxGeometry(0.006, 0.11, 0.006), brass); needle.position.set(0, 0.065, 0.012); beam.add(needle);
    const arc = new T.Mesh(new T.TorusGeometry(0.115, 0.003, 4, 24, 0.7), brass); arc.rotation.z = Math.PI / 2 - 0.35; arc.position.set(pivot.x, pivot.y, 0.008); g.add(arc);
    const tick = new T.Mesh(new T.BoxGeometry(0.004, 0.022, 0.004), brass); tick.position.set(pivot.x, pivot.y + 0.118, 0.008); g.add(tick);
    const leftHold = new T.Group(), rightHold = new T.Group(); panL.add(leftHold); panR.add(rightHold);
    leftHold.position.y = rightHold.position.y = -0.172;                                       // the dish surface, 0.17 m under the hook
    P.scene.add(g);
    const st = { def, group: g, beam, panL, panR, hookL, hookR, pivot, leftHold, rightHold, top, scale: s, fulcrum: new T.Vector3() };
    st.fulcrum.copy(pivot).multiplyScalar(s).applyAxisAngle(new T.Vector3(0, 1, 0), g.rotation.y).add(g.position);
    stations.push(st); setBeam(st, 0);
  }
  function setBeam(st, theta) {
    st.beam.rotation.z = theta; const c = Math.cos(theta), sn = Math.sin(theta);
    for (const [pan, h] of [[st.panL, st.hookL], [st.panR, st.hookR]]) { const dx = h.x - st.pivot.x, dy = h.y - st.pivot.y; pan.position.set(st.pivot.x + dx * c - dy * sn, st.pivot.y + dx * sn + dy * c, h.z); }
  }
  // counter weights and the sample on the pans
  const wGeo = new Map(); const weightMesh = (label) => { if (!wGeo.has(label)) { const r = 0.011 + 0.016 * Math.cbrt(label / 1000), h = r * 1.25; const pts = [[0, 0], [r, 0], [r, h], [r * 0.45, h], [r * 0.45, h * 1.25], [r * 0.6, h * 1.4], [0, h * 1.45]].map(([a, b]) => new T.Vector2(a, b)); wGeo.set(label, new T.LatheGeometry(pts, 14)); } const m = new T.Mesh(wGeo.get(label), brass); m.castShadow = true; return m; };
  function sampleMesh(id) {
    const shape = index.samples.get(id)?.shape, g = new T.Group();
    if (shape === 'iron') { const m = new T.Mesh(new T.LatheGeometry([[0, 0], [0.034, 0], [0.034, 0.04], [0.014, 0.04], [0.014, 0.05], [0.02, 0.058], [0, 0.06]].map(([a, b]) => new T.Vector2(a, b)), 16), iron); g.add(m); }
    else if (shape === 'tray') { const t = new T.Mesh(new T.CylinderGeometry(0.075, 0.07, 0.016, 18), trayM); t.position.y = 0.008; const l = new T.Mesh(new T.CylinderGeometry(0.066, 0.066, 0.012, 18), teaM); l.position.y = 0.02; g.add(t, l); }
    else { const b = new T.Mesh(new T.SphereGeometry(0.05, 12, 9), sackM); b.scale.set(1, 0.85, 0.9); b.position.y = 0.042; const n = new T.Mesh(new T.CylinderGeometry(0.012, 0.022, 0.03, 8), sackM); n.position.y = 0.09; g.add(b, n); }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; }); return g;
  }
  function dress(st, bal) {
    st.leftHold.clear(); st.rightHold.clear();
    if (bal.left) st.leftHold.add(sampleMesh(bal.left));
    const pieces = bal.right.map((i) => bal.set.weights[i]).sort((a, b) => b - a);
    pieces.forEach((label, k) => { const m = weightMesh(label), ring = k === 0 ? 0 : 0.034 + 0.012 * Math.floor((k - 1) / 6), a = k === 0 ? 0 : ((k - 1) % 6) / 6 * Math.PI * 2 + 0.3; m.position.set(Math.cos(a) * ring, 0, Math.sin(a) * ring); st.rightHold.add(m); });
  }

  // ---------------------------------------------------------------- interaction target
  const me = P.character.root.position;
  interact.addSource(() => stations.map((st) => ({ id: st.def.id, name: st.def.name, verb: 'Weigh', x: st.fulcrum.x, y: st.top.y + 0.35, z: st.fulcrum.z, r: 2.4, prio: st.def.prio, onAct: () => open(st) })));
  interact.addBlocker(() => !!session);

  // ---------------------------------------------------------------- station camera: three-quarter view, verified like the chase camera
  const cam = P.camera, Quat = cam.quaternion.constructor, Mat4 = cam.matrixWorld.constructor;          // the vendored three bundle does not export these
  const from = { p: new T.Vector3(), q: new Quat() }, to = { p: new T.Vector3(), q: new Quat() };
  // The station camera checks the game's own camera boxes (Sky Quay boxes carry real floors and tops since the Q3-B camera-box fix in sky-quay.js).
  function framing(st) {
    const F = st.fulcrum.clone(), narrow = innerWidth < 640, look = F.clone().add(new T.Vector3(0, narrow ? -0.95 : -0.12 * st.scale, 0));   // narrow screens: the sheet covers the lower half, so the balance is framed high
    const front = new T.Vector3(0, 0, 1).applyAxisAngle(new T.Vector3(0, 1, 0), st.group.rotation.y);
    const pp = P.character.root.position, head = new T.Vector3(pp.x, pp.y + 1.65, pp.z), chest = new T.Vector3(pp.x, pp.y + 1.2, pp.z);
    const tries = [];
    for (const ang of [0.3, 0.5, 0.75, 1.0]) for (const side of [1, -1]) tries.push({ side, ang });   // near front-on, low: the beam's tilt reads instead of being flattened by perspective
    for (const t of tries) {
      const dir = front.clone().applyAxisAngle(new T.Vector3(0, 1, 0), t.side * t.ang);
      for (const d of [1.7, 1.45, 1.2]) {
        const p = F.clone().addScaledVector(dir, d).add(new T.Vector3(0, narrow ? 0.5 : 0.22, 0));
        if (p.y < P.heightAt(p.x, p.z) + 0.5) continue;
        const free = P.clearDistance(look, p, P.camObs, 0.28, P.heightAt);
        if (free < look.distanceTo(p) - 0.05) continue;
        if (segDist(head, look, p) < 0.55 || segDist(chest, look, p) < 0.5) continue;               // keep the explorer's head and body out of the shot
        if (p.distanceTo(head) < 1.2) continue;                                                       // and the faded head out of the frame edge (Weighhouse: 0.86 m filled a third of the view)
        return { p, look, tried: t, d };
      }
    }
    return null;
  }
  function segDist(q, a, b) { const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, q.clone().sub(a).dot(ab) / ab.lengthSq())); return a.clone().addScaledVector(ab, t).distanceTo(q); }
  let session = null, blend = 0, camHeld = false;
  const baseUpdate = P.follow.update;
  P.follow.update = function (...a) {
    baseUpdate.apply(this, a);
    if (!session && !camHeld) return;
    const k = reduced ? 1 : Math.min(1, blend / 0.45), e = k * k * (3 - 2 * k);
    if (session && session.frame) { cam.position.lerpVectors(from.p, to.p, e); cam.quaternion.slerpQuaternions(from.q, to.q, e); }
    else if (camHeld) { const kk = reduced ? 1 : Math.min(1, blend / 0.4); cam.position.lerpVectors(to.p, cam.position.clone(), kk * kk * (3 - 2 * kk)); cam.quaternion.slerpQuaternions(to.q, cam.quaternion.clone(), kk * kk * (3 - 2 * kk)); if (kk >= 1) camHeld = false; }
  };

  // ---------------------------------------------------------------- the panel
  const dlg = ui.el('dialog', 'rpg rpg-weigh'); dlg.setAttribute('aria-labelledby', 'rpg-weigh-t'); P.uiRoot.append(dlg);
  const live = ui.el('div', '', ''); live.setAttribute('aria-live', 'polite'); live.style.cssText = 'position:fixed;left:-9999px;top:0'; P.uiRoot.append(live);
  const testBench = params.get('q3bench') === '1';                                         // Q3-C: the story hands out samples; ?q3bench=1 keeps the Q3-B bench (every sample)
  function itemsFor() {
    const bag = [...index.samples.keys()].filter((id) => (engine.state.items[id] || 0) > 0);
    return testBench ? [...index.samples.keys()] : bag;
  }
  // the weight sets this station offers now (Q3-C: `sets` with conditions, e.g. Hendra's coin weights once he lends them); the bench offers all
  function setsFor(st) { return testBench || !st.def.sets ? weighing.sets.map((x) => x.id) : st.def.sets.filter((x) => !x.when || engine.cond(x.when)).map((x) => x.set); }
  const focusKey = () => { const a = document.activeElement; if (!a || !dlg.contains(a)) return null; for (const k of ['w', 'item', 'set', 'rec', 'leave']) if (a.dataset?.[k] != null) return `[data-${k}="${a.dataset[k]}"]`; return a.hasAttribute?.('data-assist') ? '[data-assist]' : null; };
  function statusOf(b) {
    const st = b.status();
    const state = !b.left ? 'Put something on the left pan' : !b.right.length ? 'Add counter weights' : st.balanced ? 'Balanced' : st.heavier === 'even' ? 'Settling…' : st.heavier === 'left' ? 'Left pan heavier' : 'Right pan heavier';
    const gap = settings.assist ? (b.left && b.right.length && !st.balanced && st.heavier !== 'even' ? `Assist: ${st.heavier === 'left' ? 'add about' : 'take off about'} ${st.gap.replace(/^about /, '')}` : '') : 'Precise mode: read the pointer.';
    return { st, state, gap, key: [st.reading, state, gap, st.balanced].join('|') };
  }
  function statusHtml(x) { return `<span class="big">${x.st.reading} g</span><span class="st ${x.st.balanced ? 'ok' : ''}">${x.state}</span><span class="gap">${ui.esc(x.gap)}</span>`; }
  function updateStatus() {
    const s = session; if (!s) return; const x = statusOf(s.bal); if (x.key === s.statusKey) return; s.statusKey = x.key;
    const r = dlg.querySelector('.read'); if (r) r.innerHTML = statusHtml(x);
    dlg.querySelector('[data-rec]')?.setAttribute('aria-disabled', String(!x.st.balanced));
    const ann = x.st.balanced ? `Balanced at ${x.st.reading} grams` : x.state;
    if (ann !== s.lastAnn && (x.st.balanced || /heavier/.test(ann))) { live.textContent = ann; s.lastAnn = ann; }
  }
  function render() {
    const s = session; if (!s) return; const b = s.bal, e = ui.esc; const keep = s.focus || focusKey(); s.focus = null;
    const pieces = b.set.weights.map((w, i) => `<button type="button" data-w="${i}" aria-pressed="${b.right.includes(i)}" aria-label="${w} gram weight${b.right.includes(i) ? ', on the pan' : ''}">${w >= 1000 ? w / 1000 + ' kg' : w + ' g'}<kbd>${i < 9 ? i + 1 : i === 9 ? 0 : ''}</kbd></button>`).join('');
    const items = itemsFor().map((id) => { const smp = index.samples.get(id); return `<button type="button" data-item="${id}" aria-pressed="${b.left === id}">${e(smp.name)}${b.left === id ? '<small>on the left pan</small>' : ''}</button>`; }).join('');
    const offer = setsFor(s.st);
    const sets = offer.length > 1 ? `<div><h3>Counter weights</h3><div class="sets">${offer.map((id) => index.sets.get(id)).map((x) => `<button type="button" data-set="${x.id}" aria-pressed="${b.set.id === x.id}">${e(x.name)}</button>`).join('')}</div></div>` : '';
    const x = statusOf(b); s.statusKey = x.key;
    dlg.innerHTML = `<div class="rpg-card"><div><h2 id="rpg-weigh-t">${e(s.st.def.name)}</h2><div class="sub">${e(b.set.name)} · ${e(s.st.def.surface)}</div></div>
      <div><h3>Left pan${testBench ? ' · test bench' : ''}</h3><div class="items">${items || '<p class="note">You carry nothing to weigh. Samples come from the people you help.</p>'}</div></div>
      ${sets}<div><h3>Right pan · press 1–9, 0 to add, Shift to take off</h3><div class="wts">${pieces}</div></div>
      <div class="read">${statusHtml(x)}</div>
      <div class="act"><button type="button" class="rec" data-rec="1" aria-disabled="${!x.st.balanced}">Record in ledger <kbd>Enter</kbd></button><button type="button" data-leave="1">Leave <kbd>Esc</kbd></button></div>
      ${s.msg ? `<p class="note">${e(s.msg)}</p>` : ''}
      <div class="foot"><label><input type="checkbox" data-assist ${settings.assist ? 'checked' : ''}> Assist</label><span>Tab moves · Space presses</span></div></div>`;
    if (keep) dlg.querySelector(keep)?.focus({ preventScroll: true });
  }
  function makeBal(setId, keep) { const b = createBalance(index, { set: setId, flags: engine.state.flags, reducedMotion: reduced }); if (keep?.left) b.setLeft(keep.left); return b; }
  dlg.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button,input'); if (!btn || !session) return; const b = session.bal;
    if (btn.dataset.w) { const i = +btn.dataset.w; if (b.right.includes(i)) b.remove(i); else b.add(i); session.focus = `[data-w="${i}"]`; dressNow(); }
    else if (btn.dataset.item) { b.setLeft(btn.dataset.item); session.focus = `[data-item="${btn.dataset.item}"]`; dressNow(); }
    else if (btn.dataset.set) { session.bal = makeBal(btn.dataset.set, { left: b.left }); session.focus = `[data-set="${btn.dataset.set}"]`; dressNow(); }
    else if (btn.dataset.rec) recordNow();
    else if (btn.dataset.leave) close('button');
    else if (btn.hasAttribute('data-assist')) { settings.assist = btn.checked; saveSettings(P.settings, settings); session.focus = '[data-assist]'; render(); }
  });
  dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); close('escape'); });
  dlg.addEventListener('keydown', (ev) => {
    if (!session || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const m = /^(Digit|Numpad)(\d)$/.exec(ev.code);
    if (m) { ev.preventDefault(); if (ev.repeat) return; const n = +m[2], i = n === 0 ? 9 : n - 1, b = session.bal; if (i >= b.set.weights.length) return; if (ev.shiftKey) b.remove(i); else b.add(i); dressNow(); return; }
    if (ev.key === 'Enter' && !ev.target.closest('[data-leave]')) { ev.preventDefault(); if (!ev.repeat) recordNow(); return; }   // Enter always records; Space presses the focused button
    if (ev.key.toLowerCase() === 'e' && !ev.repeat) { ev.preventDefault(); ev.stopImmediatePropagation(); }   // E does nothing here (it would otherwise reach the world)
  });
  function dressNow() { session.msg = ''; dress(session.st, session.bal); render(); }
  function recordNow() {
    const s = session; if (!s) return; const r = s.bal.record();
    if (!r) { s.msg = 'The beam is not balanced yet.'; live.textContent = s.msg; render(); return; }
    const before = engine.state.measurements.length;
    engine.emit('weigh', { station: s.st.def.id, ...r });
    const m = engine.state.measurements.at(-1), smp = index.samples.get(r.item);
    s.msg = engine.state.measurements.length > before ? `Recorded: ${smp.name}, ${r.reading} g on ${s.bal.set.short}.` : 'That reading is already in your ledger.';
    live.textContent = s.msg; log('weigh', `${r.item} ${r.set} ${r.reading}${m?.card ? ' ' + m.card : ''}`); render();
  }

  function open(st) {
    if (session) return;
    lockOut(); const offer = setsFor(st); const bal = makeBal(offer.includes(st.def.set) ? st.def.set : offer[0] || st.def.set);
    session = { st, bal, frame: framing(st), msg: '', focus: null, t0: performance.now(), lastAnn: '', statusKey: '' };
    from.p.copy(cam.position); from.q.copy(cam.quaternion); blend = 0;
    if (session.frame) { const m = new Mat4().lookAt(session.frame.p, session.frame.look, new T.Vector3(0, 1, 0)); to.p.copy(session.frame.p); to.q.setFromRotationMatrix(m); }
    dress(st, bal); render(); dlg.showModal(); dlg.querySelector('[data-item]')?.focus({ preventScroll: true });
    log('weigh:open', st.def.id + (session.frame ? '' : ' (no clear framing: follow camera kept)'));
  }
  function close(why) {
    if (!session) return; const st = session.st;
    if (session.frame) { to.p.copy(cam.position); to.q.copy(cam.quaternion); camHeld = true; blend = 0; }
    session = null; dlg.close(); st.leftHold.clear(); st.rightHold.clear(); setBeam(st, 0); lockBack(); ui.renderTracker(); log('weigh:close', why || '');
  }

  // ---------------------------------------------------------------- per frame (wrapped into the island tick, like the rest of the quest system)
  const isl = P.isl, tick = isl.tick.bind(isl); let last = performance.now();
  isl.tick = (t, camera) => {
    tick(t, camera); const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; blend += dt;
    for (const st of stations) st.group.visible = Math.hypot(st.fulcrum.x - me.x, st.fulcrum.z - me.z) < 25 || session?.st === st;   // hidden beyond 25 m
    if (!session) return;
    const st = session.bal.step(dt); setBeam(session.st, st.theta); updateStatus();
  };

  return { stations, get open() { return !!session; }, get cameraHeld() { return camHeld; }, get session() { return session; }, openStation: (id) => open(stations.find((s) => s.def.id === id)), close, framing, settings, dialog: dlg };
}

function loadSettings(storage) { try { return { assist: true, ...JSON.parse(storage.getItem('arnan:atlas:q3:settings') || '{}') }; } catch (e) { return { assist: true }; } }
function saveSettings(storage,s) { try { storage.setItem('arnan:atlas:q3:settings', JSON.stringify(s)); } catch (e) { /* ignore */ } }
