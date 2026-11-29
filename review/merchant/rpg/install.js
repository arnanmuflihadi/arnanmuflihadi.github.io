// Merchant Citadel Q2 (owner brief 2026-11-26): interactive quest engine and the first playable storyline, installed into the isolated preview.
// Additive: one import line in p2a.js. ?quests=0 removes everything (the townsfolk keep their Q1 bubble and E key); ?save=0 plays without
// reading or writing the browser save; ?newgame=1 starts clean (the old save is moved aside, not deleted); ?devhud=1 shows the dev panel.
import { createEngine } from './engine.js';
import { createDialogue } from './dialogue.js';
import { createSaveStore } from './save.js';
import { validateAll } from './validate.js';
import { createUi } from './ui.js?v=touch';
import { createInteraction } from './interact.js';
import { installWorld } from './world.js';
import { withQ3, createBoard, validateBoard } from './board.js';
import { withPart2, withSurvey } from './part2.js';

export async function installRpg(T, P, { params }) {
  if (params.get('quests') === '0' || !P.isl) return null;
  const t0 = performance.now();
  const get = (f) => P.io.fetch(`data/rpg/${f}.json`).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); });
  const [content, questFile0, dialogueFile, world0, weighing, boardData, part2, survey] = await Promise.all([get('content'), get('quests'), get('dialogue'), get('world'), get('weighing'), get('board'), get('part2'), get('survey')]);
  const pop = P.npcs || null;
  // Q3-B: the Part 2 definitions (samples, measurement cards, manual deductions, theories) always load, so a save that holds them stays valid
  // with ?q3=0; only the weighing station and the board interface are gated (?q3=1 during Q3-B).
  const q3on = params.get('q3') === '1';
  // Q3-C: Part 2 (data/rpg/part2.json) and the stream survey (survey.json). Its quests, items and clues always load (saves stay valid with
  // ?q3 off); its dialogue and world objects only with ?q3=1, so with q3 off nobody offers Part 2. Validation always checks the full merge.
  const weighAll = withSurvey(weighing, survey);
  const defs0 = withQ3({ quests: questFile0.quests, items: content.items, clues: content.clues, deductions: content.deductions, rep: content.rep }, boardData, weighAll);
  const full = withPart2({ defs: defs0, questFile: questFile0, dialogues: dialogueFile.dialogues, world: world0 }, part2, { q3on: true });
  const run = q3on ? full : withPart2({ defs: defs0, questFile: questFile0, dialogues: dialogueFile.dialogues, world: world0 }, part2, { q3on: false });
  const defs = run.defs, questFile = run.questFile, world = run.world, dialogues = run.dialogues;
  const validation = validateAll({ defs: full.defs, quests: full.questFile, dialogues: full.dialogues, world: full.world, npcIds: pop ? pop.npcs.map((n) => n.spec.id) : null });
  validation.errors.push(...validateBoard(full.defs, boardData, weighAll));
  if (validation.errors.length) console.error('[rpg] content errors', validation.errors);

  if (validation.errors.length) throw new Error('Frozen Q3-C definitions failed validation');
  const engine = createEngine(defs);
  const dialogue = createDialogue(engine, dialogues);
  const persist = params.get('save') !== '0';
  const store = createSaveStore(P.storage, { defs });

  // ---------------------------------------------------------------- UI and conversation flow
  let talking = null, wasLocked = false;
  const npcById = (id) => pop?.npcs.find((n) => n.spec.id === id) || null;
  function lockOut() { wasLocked = document.pointerLockElement === P.renderer.domElement; if (wasLocked) try { document.exitPointerLock(); } catch (e) { /* ignore */ } P.acquireModal(); }
  function lockBack() { P.releaseModal(); if (wasLocked) { try { const r = P.renderer.domElement.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* needs a gesture: a click restores it */ } } wasLocked = false; }
  function showView(v) {
    if (!v) { endTalk(); return; }
    ui.showDialogue(v);
    P.queueSave();
    const n = talking?.npc; if (n && v.emote && pop) pop.play(n, v.emote);
  }
  function endTalk(reason) {
    ui.closeDialogue(); const n = talking?.npc; talking = null; dialogue.close();
    if (n && pop) { pop.hold(n, false); pop.play(n, n.mode === 'act' ? (n.steps[n.step].clip || 'Idle_Loop') : (n.steps[n.step].walk || n.spec.walk || 'Walk_Loop')); }
    lockBack(); ui.renderTracker(); log('dialogue:end', reason || '');
  }
  const ui = createUi({ engine, content, params, root:P.uiRoot,
    onChoose: (id) => { if (talking?.note) { endTalk('note'); return; } showView(dialogue.choose(id)); P.queueSave(); },
    onClose: (why) => endTalk(why),
    onJournal: (what) => { if (what === 'closed') lockBack(); } });
  if (pop) pop.setExternal(true);

  function act(target) {
    if (target.onAct) { target.onAct(); return; }                                          // Q3-B weighing station
    if (target.kind === 'object') {
      const r = wo.use(target.id); if (!r) return;
      lockOut(); talking = { note: true }; ui.showNote(r.title, r.text); P.queueSave(); log('inspect', target.id); return;
    }
    const n = target.npc;
    if (target.kind === 'ambient') { pop.talk(n); log('bubble', n.spec.id); return; }
    const v = dialogue.open(n.spec.id); if (!v) { pop.talk(n); return; }
    lockOut(); talking = { npc: n }; pop.hold(n, true); showView(v); log('dialogue:start', n.spec.id + '.' + v.node);
  }

  const wo = installWorld(T, P, { world, quests: questFile, engine, pop });
  const interact = createInteraction(T, P, { pop, dialogue, world: wo, ui, act, params });

  // ---------------------------------------------------------------- feedback: toasts for quest events, markers, tracker
  const eventLog = [];
  function log(type, detail) { eventLog.push({ t: +(P.sim.time).toFixed(2), type, detail }); if (eventLog.length > 200) eventLog.shift(); }
  const repName = Object.fromEntries(content.rep.map((r) => [r.id, r.name]));
  let quiet = true;                                                                         // no toasts while restoring a save
  engine.on((ev) => {
    log(ev.type, ev.quest ? ev.quest + (ev.objective ? '#' + ev.objective : '') : (ev.item || ev.clue || ev.key || ev.track || ''));
    if (quiet) return;
    saveEvents.push(ev);
    P.queueSave();
    const e = ui.esc;
    if (ev.type === 'quest:started') ui.toast(`<small>New quest</small><b>${e(ev.title)}</b>`, 'quest', 5200);
    else if (ev.type === 'quest:completed') ui.toast(`<small>Quest complete</small><b>${e(ev.title)}</b>${ev.journal ? `<br>${e(ev.journal)}` : ''}`, 'quest', 7000);
    else if (ev.type === 'quest:declined') ui.toast('Quest declined. You can come back to it.', '', 3000);
    else if (ev.type === 'objective:done' && !ev.optional && ev.text) ui.toast(`◆ ${e(ev.text)}`, 'good', 3600);
    else if (ev.type === 'objective:done' && ev.optional) ui.toast(`◇ Optional: ${e(ev.text)}`, 'good', 3600);
    else if (ev.type === 'objective:failed') ui.toast(`That answer didn't hold up. ${ev.retry === 'objective' ? 'You can try again.' : ''}`, 'bad', 4200);
    else if (ev.type === 'item:gain') ui.toast(`Added to your bag: <b>${e(ev.name)}</b>`, '', 3600);
    else if (ev.type === 'item:lose') ui.toast(`Handed over: <b>${e(ev.name)}</b>`, '', 3000);
    else if (ev.type === 'clue') ui.toast(`Clue recorded: <b>${e(ev.text)}</b> <span style="opacity:.7">(L)</span>`, '', 3800);
    else if (ev.type === 'deduction') ui.toast(`<small>Deduction</small><b>${e(ev.text)}</b>`, 'quest good', 5200);
    else if (ev.type === 'rep') ui.toast(`${e(repName[ev.track] || ev.track)} ${ev.delta > 0 ? '+' : ''}${ev.delta}`, ev.delta > 0 ? 'good' : 'bad', 3200);
    else if (ev.type === 'coins') ui.toast(`+${ev.amount} keping`, 'good', 3200);
    else if (ev.type === 'toast') ui.toast(e(ev.text), '', 5200);
    if (ev.type.startsWith('objective') || ev.type.startsWith('quest') || ev.type === 'track') { ui.renderTracker(); if (ev.type === 'objective:done') flashDone(ev.quest, ev.objective); }
    if (ui.journalOpen) ui.renderJournal();
    dirty = true;
  });

  // markers: quest givers with something to offer (gold), the tracked objective's target (teal, clamped to the screen edge with its distance),
  // quest objects worth a look (small ring, only within 10 m), a short green flash where an objective was completed. Nothing else floats.
  const mk = new Map(); const mkEl = (key, cls) => { let m = mk.get(key); if (!m) { m = ui.el('div', 'rpg-mk ' + cls, '<div class="d"></div><span></span>'); P.uiRoot.append(m); mk.set(key, m); } m.className = 'rpg-mk ' + cls; m.used = true; return m; };
  const flashes = [];
  function targetPos(t) {
    if (!t || typeof t !== 'object') return null;
    if (t.npc) { const n = npcById(t.npc); return n ? [n.pos.x, n.pos.y + (n.spec.h || 1.7) + 0.55, n.pos.z, n] : null; }
    if (t.object) { const o = wo.objects.get(t.object); return o && wo.available(o) ? [o.pos.x, o.pos.y + 0.55, o.pos.z] : null; }
    if (t.area) { const a = questFile.areas.find((x) => x.id === t.area); return a ? [a.at[0], P.heightAt(a.at[0], -a.at[1]) + 2.4, -a.at[1]] : null; }
    return null;
  }
  function flashDone(q, o) { const od = engine.quests.get(q)?.objectives.find((x) => x.id === o); const p = targetPos(od?.marker || od?.target); if (p) flashes.push({ p, until: performance.now() + 2600 }); }
  const v3 = new T.Vector3(), me = P.character.root.position;
  function project(x, y, z) { v3.set(x, y, z).project(P.camera); const r = P.renderer.domElement.getBoundingClientRect(); return { on: v3.z < 1 && Math.abs(v3.x) < 1 && Math.abs(v3.y) < 1, behind: v3.z > 1, sx: r.left + (v3.x + 1) / 2 * r.width, sy: r.top + (1 - v3.y) / 2 * r.height, r }; }
  const part2Ids = new Set(part2.quests.map((q) => q.id));
  const givers = questFile.quests.filter((q) => q3on || !part2Ids.has(q.id)).map((q) => ({ q: q.id, npc: q.giver }));
  let trackDist = '';
  function updateMarkers() {
    for (const m of mk.values()) m.used = false;
    const S = engine.state, hide = !P.present || ui.dialogueOpen || ui.journalOpen || params.get('markers') === '0';
    if (!hide) {
      for (const g of givers) {                                                              // available quest: gold marker over the giver (within 40 m)
        if (engine.questState(g.q) !== 'available') continue; const p = targetPos({ npc: g.npc }); if (!p) continue;
        if (Math.hypot(p[0] - me.x, p[2] - me.z) > 40) continue; const s = project(p[0], p[1], p[2]); if (!s.on) continue;
        const m = mkEl('g:' + g.q, 'giver'); m.style.display = 'flex'; m.style.left = s.sx + 'px'; m.style.top = s.sy + 'px'; m.querySelector('span').textContent = '';
      }
      const o = S.tracked && engine.current(S.tracked); const tp = o && targetPos(o.marker || o.target); trackDist = '';
      if (tp) {
        const d = Math.hypot(tp[0] - me.x, tp[2] - me.z); trackDist = d > 6 ? Math.round(d) + ' m' : 'here';
        const s = project(tp[0], tp[1], tp[2]), m = mkEl('track', s.on ? 'track' : 'track edge'); m.style.display = 'flex';
        if (s.on) { m.style.left = s.sx + 'px'; m.style.top = s.sy + 'px'; }
        else { let x = (s.sx - s.r.left) / s.r.width * 2 - 1, y = (s.sy - s.r.top) / s.r.height * 2 - 1; if (s.behind) { x = -x; y = Math.abs(y) < 0.5 ? 0.9 : -y; } const k = 0.9 / Math.max(Math.abs(x), Math.abs(y), 0.0001); x *= k; y *= k; m.style.left = s.r.left + (x + 1) / 2 * s.r.width + 'px'; m.style.top = s.r.top + (y + 1) / 2 * s.r.height + 'px'; }
        m.querySelector('span').textContent = d > 6 ? Math.round(d) + ' m' : '';
      }
      for (const ob of wo.objects.values()) {                                                // quest objects within 10 m that still have something to say
        if (!wo.available(ob) || S.inspected.includes(ob.id) && !ob.def.uses.some((u) => u.gone)) continue;
        if (Math.hypot(ob.pos.x - me.x, ob.pos.z - me.z) > 10) continue; const s = project(ob.pos.x, ob.pos.y + 0.45, ob.pos.z); if (!s.on) continue;
        const m = mkEl('o:' + ob.id, 'look'); m.style.display = 'flex'; m.style.left = s.sx + 'px'; m.style.top = s.sy + 'px'; m.querySelector('span').textContent = '';
      }
      const now = performance.now();
      flashes.forEach((f, i) => { if (f.until < now) return; const s = project(f.p[0], f.p[1], f.p[2]); if (!s.on) return; const m = mkEl('f:' + i, 'done'); m.style.display = 'flex'; m.style.left = s.sx + 'px'; m.style.top = s.sy + 'px'; m.querySelector('span').textContent = 'done'; });
      while (flashes.length && flashes[0].until < now) flashes.shift();
    }
    for (const [k, m] of mk) if (!m.used) { m.style.display = 'none'; if (k.startsWith('f:')) { m.remove(); mk.delete(k); } }
  }

  // ---------------------------------------------------------------- keys: L ledger, I bag (only while playing; dialogue and ledger handle their own keys)
  function openJournal(k) {

    if (ui.dialogueOpen || ui.journalOpen || document.querySelector('dialog.rpg-weigh[open],dialog.rpg-survey[open]')) return;
    lockOut(); ui.openJournal(k === 'i' ? 'bag' : 'quests');
  }

  // ---------------------------------------------------------------- save / load
  let dirty = false, lastSave = performance.now();
  const saveEvents = [];
  function saveNow(why) { const ok = store.save(engine.snapshot(), null) && P.commit(saveEvents); if (ok) saveEvents.length = 0; dirty = false; lastSave = performance.now(); if (!quiet && why !== 'timer') ui.toast(ok ? 'Saved' : 'Could not save: ' + ui.esc(store.status.lastError), ok ? 'save' : 'bad', ok ? 1600 : 6000); log('save', why + (ok ? '' : ' failed')); return ok; }
  const loadInfo = store.load();
  if (loadInfo.ok) { engine.restore(loadInfo.payload.state); wo.sync(); }
  quiet = false;
  if (loadInfo.ok) ui.toast(`Welcome back. Progress restored${engine.state.tracked ? ': ' + ui.esc(engine.view(engine.state.tracked).title) : ''}.`, '', 4200);
  else if (loadInfo.reason === 'corrupt' || loadInfo.reason === 'incompatible') ui.toast(`Your saved game could not be read (${ui.esc(loadInfo.reason)}). It was kept aside and a new story begins.`, 'bad', 8000);
  ui.renderTracker();

  // ---------------------------------------------------------------- per-frame hooks (render loop and scripted stepSim, same as the townsfolk)
  let frame = 0;
  const stats = { ms: 0, frames: 0 };
  function update() {
    const c0 = performance.now(); frame++;
    interact.update(); wo.updateProps();
    if (frame % 6 === 0) { if (P.present) wo.updateAreas(); }
    if (frame % 2 === 0) updateMarkers();
    if (frame % 15 === 0 && engine.state.tracked) { const before = trackDist; if (before !== ui.tracker.dataset.d) { ui.tracker.dataset.d = before; ui.renderTracker(before); } }
    if (talking?.npc) { const n = talking.npc; if (Math.hypot(n.pos.x - me.x, n.pos.z - me.z) > 4.5) endTalk('walked away'); }
    if (dirty && performance.now() - lastSave > 500 && !ui.dialogueOpen) saveNow('progress');
    else if (performance.now() - lastSave > 60000) saveNow('timer');
    stats.ms += performance.now() - c0; stats.frames++;
  }
  const isl = P.isl, tick = isl.tick.bind(isl); isl.tick = (t, camera) => { tick(t, camera); update(); };

  // ---------------------------------------------------------------- Q3-B: deduction board in the ledger and the Weighhouse balance (?q3=1)
  const board = createBoard(engine, boardData, weighAll);
  let q3 = null;
  if (q3on) {
    const { installBoardUi } = await import('./board-ui.js');
    const { installWeighing } = await import('./weigh-view.js');
    q3 = { board, boardUi: installBoardUi({ engine, board, ui, weighing, root:P.uiRoot, storage:P.settings }) };
    q3.weigh = await installWeighing(T, P, { engine, weighing, ui, interact, lockOut, lockBack, params, log });
    const { installSurvey } = await import('./survey.js');
    const { installWorldState } = await import('./world-state.js');
    q3.survey = installSurvey(T, P, { engine, survey, ui, interact, lockOut, lockBack, params, log });
    q3.boardUi.setTop(q3.survey.ledgerTop);
    q3.worldState = installWorldState(T, P, { engine, pop, wo });
  }
  engine.on(() => { wo.sync(); q3?.worldState?.apply(); });   // Q3-C: objects that appear later; lasting consequences
  engine.on((ev) => {
    if (quiet) return; const e = ui.esc;
    if (ev.type === 'measurement') ui.toast(ev.card ? `<small>Measurement</small><b>${e(ev.text)}</b> <span style="opacity:.7">(L)</span>` : `Measurement recorded: <b>${ev.reading} ${ev.set === survey.set.id ? 'cm' : 'g'}</b>`, 'quest', 4800);
    else if (ev.type === 'theory') ui.toast(`<small>Theory</small><b>${e(ev.text)}</b>`, 'quest', 4800);
    else if (ev.type === 'revised') ui.toast(`<small>Revised</small><b>${e(engine.clues.get(ev.old)?.title || board.titleOf(ev.old))}</b> no longer holds`, 'quest', 5200);
  });

  const api = { openJournal, engine, dialogue, ui, interact, world: wo, store, board, get q3() { return q3; }, weighing, boardData, part2, survey, validation, eventLog, stats, loadInfo, act, endTalk, saveNow, content, quests: questFile, dialogues: dialogueFile, worldData: world,
    get talking() { return talking; }, loadMs: Math.round(performance.now() - t0), persist };
  if (params.get('rpgdebug') === '1') console.log('[rpg] installed', { validation, loadInfo, world: wo.report });
  return api;
}

