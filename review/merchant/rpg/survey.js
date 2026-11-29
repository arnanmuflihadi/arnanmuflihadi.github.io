// Merchant Citadel Q3-C: the stream survey (Q05 The Water Line), browser side. Spec: docs/planning/merchant-citadel/q3-design/05-survey.md.
//   Five gauge stones stand at the water's edge of the real stream (data/rpg/survey.json; heights re-measured on WATER_STREAM at install).
//   Each stone carries the founding water line and a scale every 5 cm, painted on the face that looks at the bank. With Dewi's water staff
//   in the bag, E at a stone opens a close view of it and the reading panel: move the brass marker to where the water meets the scale
//   (Up/Down, Shift for 5 cm), then E or Enter records it. The chart (profile of the readings) is in the panel and on the ledger's Evidence
//   page; once both ends of a stretch are read it can be marked as "where the water leaves" (rules: rpg/survey-rules.js).
//   Nothing here changes collision, terrain or the camera module: the close view is a short blend on top of the follow update, as at the balance.
import { recordReading, profile, markSegment, markable } from './survey-rules.js';

const CSS = `
.rpg-survey{position:fixed;inset:16px 16px 16px auto;margin:0;width:min(380px,calc(100vw - 32px));max-height:calc(100vh - 32px);border:0;padding:0;background:transparent;color:var(--ink);overflow:visible}
.rpg-survey::backdrop{background:transparent}
.rpg-survey .rpg-card{display:flex;flex-direction:column;gap:10px;padding:14px 16px 12px;max-height:calc(100vh - 32px);overflow:auto;box-sizing:border-box;color:var(--ink)}
.rpg-survey h2{font:700 19px/1.2 Georgia,serif}
.rpg-survey h2{margin:0}.rpg-survey h3{margin:0 0 4px;font:600 11px system-ui;letter-spacing:.08em;text-transform:uppercase;color:var(--ink2)}
.rpg-survey .sub{font-size:12.5px;color:var(--ink2)}
.rpg-survey .reading{display:flex;align-items:center;gap:10px}.rpg-survey .reading input{flex:1;accent-color:#9b7a35;min-height:44px}
.rpg-survey .reading output{font:700 22px Georgia,serif;min-width:84px;text-align:right}
.rpg-survey .act{display:flex;gap:8px}.rpg-survey .act button{all:unset;box-sizing:border-box;cursor:pointer;min-height:44px;flex:1;text-align:center;border-radius:8px;border:1px solid rgba(107,81,52,.3);background:rgba(255,255,255,.42);padding:10px;font:600 14px system-ui}
.rpg-survey .act .rec{background:var(--teal);color:#fff;border-color:var(--teal2)}
.rpg-survey .act button:focus-visible,.rpg-sv-chart button:focus-visible{outline:3px solid #e1b64b;outline-offset:2px}
.rpg-survey kbd{font:600 11px ui-monospace,monospace;opacity:.75;margin-left:6px}
.rpg-survey .note{margin:0;font-size:13px}
.rpg-sv-chart{border:1px solid rgba(107,81,52,.25);border-radius:8px;padding:8px 10px;background:rgba(255,255,255,.35)}
.rpg-sv-chart svg{width:100%;max-width:440px;height:auto;display:block}
.rpg-bd .rpg-sv-chart{max-width:520px;margin:0 0 10px}
.rpg-sv-chart .segs{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
.rpg-sv-chart .segs button{all:unset;box-sizing:border-box;cursor:pointer;min-height:36px;padding:6px 9px;border-radius:7px;border:1px solid rgba(107,81,52,.3);background:rgba(255,255,255,.5);font:600 12.5px system-ui}
.rpg-sv-chart .segs button[aria-pressed=true]{background:#8c3e45;color:#fff;border-color:#6d2c33}
.rpg-sv-chart .segs button[disabled]{opacity:.45;cursor:default}
.rpg-sv-chart p{margin:6px 0 0;font-size:12.5px}
@media (max-width:640px){.rpg-survey{inset:auto 0 0 0;width:100vw;max-width:100vw;max-height:58vh}.rpg-survey .rpg-card{border-radius:14px 14px 0 0;max-height:58vh}}`;

export function installSurvey(T, P, { engine, survey, ui, interact, lockOut, lockBack, params, log }) {
  const style = document.createElement('style'); style.textContent = CSS; P.uiRoot.append(style);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const settings = (() => { try { return { assist: true, ...JSON.parse(P.settings.getItem('arnan:atlas:q3:settings') || '{}') }; } catch (e) { return { assist: true }; } })();
  const group = new T.Group(); group.name = 'Q3_SURVEY'; P.scene.add(group);
  const cam = P.camera, Quat = cam.quaternion.constructor, Mat4 = cam.matrixWorld.constructor;
  const hasStaff = () => (engine.state.items['mc.item.water-staff'] || 0) > 0;

  // ---------------------------------------------------------------- the water surface at a stone: a downward ray on the stream mesh
  let stream = null; P.scene.traverse((o) => { if (o.name === 'WATER_STREAM') stream = o; });
  const ray = new T.Raycaster();
  function waterAt(x, z, fallback) {
    if (!stream) return fallback; ray.set(new T.Vector3(x, fallback + 3, z), new T.Vector3(0, -1, 0)); ray.far = 8;
    const h = ray.intersectObject(stream, false)[0]; return h ? h.point.y : fallback;
  }
  // the visible waterline: the stream mesh is drawn level with the terrain (no carved channel), so where the bank is higher than the stream
  // surface the water meets the stone at the ground. The carved scale is set from whichever is higher, so what the player sees is what reads.
  const skip = (o) => { for (let x = o; x; x = x.parent) if (/Q3_|NPC|RPG|WILD/.test(x.name || '') || x === P.character.root) return true; return o === stream; };
  function visibleGround(x, z, y0) { ray.set(new T.Vector3(x, y0 + 4, z), new T.Vector3(0, -1, 0)); ray.far = 10; const h = ray.intersectObjects(P.scene.children.filter((o) => !skip(o) && !o.isLight), true).find((i) => i.object.isMesh && !skip(i.object)); return h ? h.point.y : -Infinity; }
  // nearest stream surface point (the stone stands just inside the water's edge, so search a small disc)
  function waterNear(x, z, fallback) { for (const r of [0, 0.15, 0.3, 0.45]) for (let a = 0; a < 6.28; a += 0.79) { const y = waterAt(x + Math.cos(a) * r, z + Math.sin(a) * r, NaN); if (!Number.isNaN(y)) return y; } return fallback; }

  // ---------------------------------------------------------------- the stones: carved face (canvas), founding line, brass marker, assist glint
  const stoneM = new T.MeshStandardMaterial({ color: 0x5a5650, roughness: 0.95 }), capM = new T.MeshStandardMaterial({ color: 0x474440, roughness: 0.9 });
  const brass = new T.MeshStandardMaterial({ color: 0xc19a45, metalness: 0.75, roughness: 0.3 });
  const glintM = new T.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.75, depthWrite: false });
  const W = 0.36, D = 0.26;                                                          // a squared marker stone, readable from the bank at the follow camera
  const stones = survey.gauges.map((g) => {
    const x = g.stone[0], z = -g.stone[1], streamY = waterNear(x, z, g.water), water = Math.max(streamY, visibleGround(x, z, streamY));
    const line = water - g.reading / 100;                                            // reading -28: the carved line is 28 cm above the water
    const bottom = Math.min(water, line - 0.55) - 0.25, top = Math.max(line + 0.3, P.heightAt(x, z) + 0.75), H = top - bottom;   // stands at least 0.75 m above the bank
    const c = document.createElement('canvas'); c.width = 128; c.height = Math.round(512 * H / 1.1); const k = c.height / H, cx = c.getContext('2d');
    cx.fillStyle = '#8f8a7e'; cx.fillRect(0, 0, 128, c.height);
    for (let i = 0; i < 260; i++) { cx.fillStyle = `rgba(${60 + (i * 37) % 60},${58 + (i * 53) % 50},${50 + (i * 29) % 45},.18)`; cx.fillRect((i * 47) % 128, (i * 91) % c.height, 2 + i % 5, 2 + i % 4); }
    const yOf = (y) => (top - y) * k;
    cx.strokeStyle = '#3b2f22'; cx.fillStyle = '#3b2f22'; cx.textAlign = 'right'; cx.font = 'bold 15px Georgia';
    cx.lineWidth = 5; cx.beginPath(); cx.moveTo(8, yOf(line)); cx.lineTo(120, yOf(line)); cx.stroke();                 // the founding line
    for (let cm = 5; cm <= 50; cm += 5) { const y = yOf(line - cm / 100); cx.lineWidth = cm % 10 ? 2 : 3; cx.beginPath(); cx.moveTo(cm % 10 ? 70 : 52, y); cx.lineTo(120, y); cx.stroke(); if (cm % 10 === 0) cx.fillText(String(cm), 46, y + 5); }
    const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace;
    const face = new T.MeshStandardMaterial({ map: tex, roughness: 0.9 });
    const mesh = new T.Mesh(new T.BoxGeometry(W, H, D), face); mesh.castShadow = true; mesh.receiveShadow = true;   // one material: the scale is carved on all four sides (any clear camera angle reads it); the cap covers the top
    const grp = new T.Group(); grp.name = 'Q3_GAUGE:' + g.id; grp.position.set(x, 0, z);
    grp.rotation.y = Math.atan2(g.stand[0] - g.stone[0], -g.stand[1] + g.stone[1]);   // face the bank
    mesh.position.y = bottom + H / 2; grp.add(mesh);
    const cap = new T.Mesh(new T.BoxGeometry(W + 0.08, 0.08, D + 0.08), capM); cap.position.y = top + 0.04; grp.add(cap);
    const marker = new T.Mesh(new T.BoxGeometry(W + 0.06, 0.018, 0.05), brass); marker.position.set(0, line, D / 2 + 0.02); marker.visible = false; grp.add(marker);
    const glint = new T.Mesh(new T.PlaneGeometry(W + 0.08, 0.012), glintM); glint.position.set(0, water + 0.004, D / 2 + 0.03); glint.visible = false; grp.add(glint);
    group.add(grp);
    return { g, grp, marker, glint, water, streamY, line, x, z, top, aim: Math.max(line + 0.25, P.heightAt(x, z) + 0.5) };   // the prompt aims above the bank: the ground under a stone can sit above the water
  });

  // ---------------------------------------------------------------- interaction: a stone is a target only with the staff in the bag
  interact.addSource(() => (hasStaff() ? stones.map((s) => ({ id: s.g.id, name: s.g.name, verb: 'Read', x: s.x, y: s.aim, z: s.z, r: 2.6, prio: 2, onAct: () => open(s) })) : []));

  // ---------------------------------------------------------------- close view of the stone (blend on top of the follow update)
  let session = null, blend = 0, camHeld = false;
  const from = { p: new T.Vector3(), q: new Quat() }, to = { p: new T.Vector3(), q: new Quat() };
  const baseUpdate = P.follow.update;
  P.follow.update = function (...a) {
    baseUpdate.apply(this, a);
    if (!session && !camHeld) return;
    if (session?.frame) { const k = reduced ? 1 : Math.min(1, blend / 0.45), e = k * k * (3 - 2 * k); cam.position.lerpVectors(from.p, to.p, e); cam.quaternion.slerpQuaternions(from.q, to.q, e); }
    else if (camHeld) { const kk = reduced ? 1 : Math.min(1, blend / 0.4), e = kk * kk * (3 - 2 * kk); cam.position.lerpVectors(to.p, cam.position.clone(), e); cam.quaternion.slerpQuaternions(to.q, cam.quaternion.clone(), e); if (kk >= 1) camHeld = false; }
  };
  function framing(s) {
    const look = new T.Vector3(s.x, (s.line + s.water) / 2, s.z), fwd = new T.Vector3(0, 0, 1).applyAxisAngle(new T.Vector3(0, 1, 0), s.grp.rotation.y);
    const narrow = innerWidth < 640;
    const tries = []; for (const up of [narrow ? 0.55 : 0.32, 0.7, 1.1]) for (const ang of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) for (const d of [1.35, 1.1, 0.9, 1.7]) tries.push([up, ang, d]);   // low and front-on first; higher and wider where a crag or rock is in the way
    for (const [up, ang, d] of tries) {
      const dir = fwd.clone().applyAxisAngle(new T.Vector3(0, 1, 0), ang);
      const p = look.clone().addScaledVector(dir, d).add(new T.Vector3(0, up, 0));
      if (p.y < P.heightAt(p.x, p.z) + 0.25) p.y = P.heightAt(p.x, p.z) + 0.25;
      const from = look.clone(); from.y = Math.max(look.y, P.heightAt(s.x, s.z) + 0.3);                // the stone's waterline can sit below the island's ground height: test the line of sight from just above it
      if (P.clearDistance(from, p, P.camObs, 0.2, P.heightAt) < from.distanceTo(p) - 0.05) continue;
      const lk = narrow ? new T.Vector3(look.x, s.water - 0.6, look.z) : look;                          // narrow screens: the sheet covers the lower half, so the waterline is framed in the top half
      return { p, look: lk };
    }
    return null;
  }

  // ---------------------------------------------------------------- panel
  const dlg = ui.el('dialog', 'rpg rpg-survey'); dlg.setAttribute('aria-labelledby', 'rpg-sv-t'); P.uiRoot.append(dlg);
  const esc = ui.esc;
  let chartMsg = null;
  function chartHtml() {
    const pts = profile(engine, survey), n = pts.length, Wd = 300, Ht = 120, x0 = 26, x1 = Wd - 10, y0 = 14, y1 = Ht - 18;
    const X = (i) => x0 + (x1 - x0) * i / (n - 1), Y = (cm) => y0 + (y1 - y0) * Math.min(1, Math.max(0, -cm / 40));
    const grid = [0, -10, -20, -30, -40].map((cm) => `<line x1="${x0}" x2="${x1}" y1="${Y(cm)}" y2="${Y(cm)}" stroke="rgba(80,60,40,${cm ? 0.18 : 0.55})" stroke-width="${cm ? 1 : 1.6}"/><text x="${x0 - 4}" y="${Y(cm) + 3.5}" font-size="9" text-anchor="end" fill="#6b5134">${cm}</text>`).join('');
    const read = pts.map((p, i) => (p.reading == null ? null : [X(i), Y(p.reading), p])).filter(Boolean);
    const path = read.length > 1 ? `<polyline points="${read.map(([x, y]) => `${x},${y}`).join(' ')}" fill="none" stroke="#2f6f73" stroke-width="2"/>` : '';
    const marked = engine.state.decisions[survey.decision];
    const seg = survey.segments.map((s, i) => (s.id === marked ? `<rect x="${X(i)}" y="${y0 - 4}" width="${X(i + 1) - X(i)}" height="${y1 - y0 + 8}" fill="rgba(140,62,69,.16)"/>` : '')).join('');
    const dots = pts.map((p, i) => `<g><text x="${X(i)}" y="${Ht - 4}" font-size="10" text-anchor="middle" fill="#3b2f22" font-weight="700">${p.short}</text>${p.reading == null ? `<circle cx="${X(i)}" cy="${y0}" r="3.5" fill="none" stroke="#9b8a70" stroke-dasharray="2 2"/>` : `<circle cx="${X(i)}" cy="${Y(p.reading)}" r="4.5" fill="${p.card ? '#2f6f73' : '#c08a3e'}"/><text x="${X(i) + 6}" y="${Y(p.reading) - 5}" font-size="9" fill="#3b2f22">${p.reading}</text>`}</g>`).join('');
    const label = `Profile of the readings, in centimetres below the founding line: ${pts.map((p) => `${p.short} ${p.reading == null ? 'not read' : p.reading}`).join(', ')}.`;
    const q5 = engine.questState('mc.q05.water-line');
    const canMark = q5 === 'active' || q5 === 'completed';
    const segs = canMark ? `<div class="segs" role="group" aria-label="Mark where the water leaves the stream">${survey.segments.map((s) => `<button type="button" data-seg="${s.id}" aria-pressed="${s.id === marked}" ${markable(engine, survey, s.id) ? '' : 'disabled'}>${esc(s.label)}</button>`).join('')}</div>` : '';
    const msg = chartMsg ? `<p role="status">${esc(chartMsg)}</p>` : canMark ? '<p>Mark the stretch where the water leaves: both ends must be read.</p>' : '';
    return `<div class="rpg-sv-chart"><h3>${engine.state.items['mc.item.annotated-chart'] ? "Dewi's annotated chart" : 'Stream chart'}</h3><svg viewBox="0 0 ${Wd} ${Ht}" role="img" aria-label="${esc(label)}">${seg}${grid}${path}${dots}</svg>${segs}${msg}</div>`;
  }
  function onChartClick(e, rerender) {
    const b = e.target.closest('button[data-seg]'); if (!b || b.disabled) return;
    const r = markSegment(engine, survey, b.dataset.seg); chartMsg = r.text; log('survey:mark', b.dataset.seg + (r.ok ? ' ok' : ' wrong')); rerender(`[data-seg="${b.dataset.seg}"]`);
  }
  // the chart on the ledger's Evidence page (board-ui calls these)
  const ledgerTop = { html: () => ((engine.state.items['mc.item.stream-chart'] || engine.state.items['mc.item.annotated-chart']) ? chartHtml() : ''), bind: (root, rerender) => root.querySelector('.rpg-sv-chart')?.addEventListener('click', (e) => onChartClick(e, () => rerender())) };

  function render(focus) {
    const s = session; if (!s) return; const keep = focus || (dlg.contains(document.activeElement) && document.activeElement.dataset?.seg ? `[data-seg="${document.activeElement.dataset.seg}"]` : null);
    const done = engine.state.measurements.filter((m) => m.item === s.g.id);
    dlg.innerHTML = `<div class="rpg-card"><div><h2 id="rpg-sv-t">${esc(s.g.name)}</h2><div class="sub">Dewi's water staff · ${esc(s.g.where)}</div></div>
      <div><h3>Where does the water meet the scale?</h3><div class="reading"><input type="range" min="-50" max="10" step="1" value="${s.value}" data-staff aria-label="Staff marker, centimetres against the founding line" aria-valuetext="${s.value} centimetres"><output>${s.value > 0 ? '+' : ''}${s.value} cm</output></div>
      <p class="note">↑/↓ moves the brass marker 1 cm (Shift: 5 cm). The thick line is the founding line, 0.</p></div>
      <div class="act"><button type="button" class="rec" data-rec="1">Record reading <kbd>E</kbd></button><button type="button" data-leave="1">Leave <kbd>Esc</kbd></button></div>
      ${s.msg ? `<p class="note" role="status">${esc(s.msg)}</p>` : done.length ? `<p class="note">Recorded here: ${done.map((m) => m.reading + ' cm' + (m.card ? '' : ' (off the scale mark: read again)')).join(', ')}.</p>` : ''}
      ${chartHtml()}
      <label class="note"><input type="checkbox" data-assist ${settings.assist ? 'checked' : ''}> Assist: a glint marks the waterline</label></div>`;
    const inp = dlg.querySelector('[data-staff]');
    inp.addEventListener('input', () => { s.value = +inp.value; dlg.querySelector('output').textContent = `${s.value > 0 ? '+' : ''}${s.value} cm`; inp.setAttribute('aria-valuetext', `${s.value} centimetres`); place(); });
    dlg.querySelector('.rpg-sv-chart').addEventListener('click', (e) => onChartClick(e, render));
    dlg.querySelector('[data-assist]').addEventListener('change', (e) => { settings.assist = e.target.checked; try { P.settings.setItem('arnan:atlas:q3:settings', JSON.stringify(settings)); } catch (x) { /* ignore */ } place(); });
    (keep ? dlg.querySelector(keep) : inp)?.focus({ preventScroll: true });
  }
  function place() { const s = session; if (!s) return; s.st.marker.position.y = s.st.line + s.value / 100; s.st.marker.visible = true; s.st.glint.visible = settings.assist; }
  dlg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.rec) record(); else if (b.dataset.leave) close('leave'); });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close('esc'); });
  dlg.addEventListener('keydown', (e) => {
    const k = e.key;
    if ((k === 'e' || k === 'E') && !e.repeat) { e.preventDefault(); e.stopPropagation(); record(); return; }
    if (k === 'Enter' && e.target.matches?.('[data-staff]')) { e.preventDefault(); record(); return; }
    if ((k === 'ArrowUp' || k === 'ArrowDown') && e.target.matches?.('[data-staff]') && e.shiftKey) { e.preventDefault(); const inp = e.target; inp.value = String(Math.max(-50, Math.min(10, +inp.value + (k === 'ArrowUp' ? 5 : -5)))); inp.dispatchEvent(new Event('input')); }
  });
  function record() {
    const s = session; if (!s) return;
    const m = recordReading(engine, survey, s.g.id, s.value);
    s.msg = m?.card ? `Recorded: ${s.g.short} reads ${s.value} cm.` : m ? `Recorded ${s.value} cm, but the water does not meet the scale there. Look again.` : `${s.value} cm is already in your ledger.`;
    log('survey:read', `${s.g.id} ${s.value}${m?.card ? ' ' + m.card : ''}`); chartMsg = null; render('[data-staff]');
  }
  function open(st) {
    if (session) return; lockOut();
    const prev = engine.state.measurements.filter((m) => m.item === st.g.id && m.card).at(-1);
    session = { st, g: st.g, value: prev ? prev.reading : -10, msg: '', frame: framing(st) };
    from.p.copy(cam.position); from.q.copy(cam.quaternion); blend = 0;
    if (session.frame) { const m = new Mat4().lookAt(session.frame.p, session.frame.look, new T.Vector3(0, 1, 0)); to.p.copy(session.frame.p); to.q.setFromRotationMatrix(m); }
    chartMsg = null; place(); render(); dlg.showModal(); log('survey:open', st.g.id + (session.frame ? '' : ' (no clear close view: follow camera kept)'));
  }
  function close(why) {
    if (!session) return; const st = session.st;
    if (session.frame) { to.p.copy(cam.position); to.q.copy(cam.quaternion); camHeld = true; blend = 0; }
    st.marker.visible = false; st.glint.visible = false; session = null; dlg.close(); lockBack(); ui.renderTracker(); log('survey:close', why || '');
  }
  interact.addBlocker?.(() => !!session);
  const isl = P.isl, tick = isl.tick.bind(isl); let last = performance.now(), fr = 0; const me = P.character.root.position;
  isl.tick = (t, camera) => { tick(t, camera); const now = performance.now(); blend += Math.min(0.1, (now - last) / 1000); last = now;
    if (++fr % 20 === 0) for (const st of stones) st.grp.visible = Math.hypot(st.x - me.x, st.z - me.z) < 45 || session?.st === st; };   // stones hidden beyond 45 m

  return { stones, ledgerTop, get open() { return !!session; }, get cameraHeld() { return camHeld; }, get session() { return session; }, openGauge: (id) => open(stones.find((s) => s.g.id === id)), close, framing, dialog: dlg, chartHtml };
}
