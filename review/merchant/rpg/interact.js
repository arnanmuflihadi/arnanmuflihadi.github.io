// Merchant Citadel Q2: context-aware interaction controller. One E key, one action, one target.
//   Candidates: townsfolk within talk range (important NPCs open a dialogue, everyone else keeps the ambient speech bubble) and quest objects.
//   Choice: in range, in front of the camera (facing), not behind a wall (line of sight on the camera obstacles), then priority (dialogue NPC 3,
//   quest object 2, ambient NPC 1) minus distance and angle. The prompt shows the action and the target before E is pressed.
//   Gating: nothing is offered while a dialogue or the ledger is open, while airborne, while input is disabled, or while any registered blocker
//   says no (contract for the Dragon System below).
//   Key handling: a capture-phase listener on window. When it uses E it calls preventDefault + stopImmediatePropagation, so the same key press
//   cannot also reach the townsfolk bubble or the dragon's own E listener (which already ignores defaultPrevented events). With no target it
//   leaves the event alone, so the dragon's mount key keeps working exactly as before.
// Dragon integration contract (not wired: the Dragon System is developed separately and is not changed here):
//   mounted   -> call P2A.rpg.interact.addBlocker(() => dragon.active): no prompts, E goes to the dragon.
//   unmounted -> nothing to do: E near a person or quest object talks / inspects; E with no target falls through to the saddle (dragon.start()).
//   The controller also exposes `claimKey(fn)`: a future mounted-state handler can claim E before the quest system sees it.
export function createInteraction(T, P, { pop, dialogue, world, ui, act, params }) {
  const player = P.character.root.position;
  const blockers = new Set(), claims = new Set(), sources = new Set();
  const state = { focus: null, last: 0, presses: 0, handled: 0, passed: 0, blockedReason: null };
  const fwd = new T.Vector3(), from = new T.Vector3(), to = new T.Vector3();
  const TALK_R = 2.6, PRIO = { dialogue: 3, object: 2, ambient: 1 };

  function blockedWhy() {
    if (ui.dialogueOpen) return 'dialogue'; if (ui.journalOpen) return 'journal';
    if (!P.input.enabled) return 'input'; if (document.hidden) return 'hidden';
    if (P.character.movement && P.character.movement.grounded === false) return 'airborne';
    for (const f of blockers) { try { if (f()) return 'blocker'; } catch (e) { /* ignore */ } }
    return null;
  }
  function visible(tx, ty, tz) {                                                          // line of sight from the chest to the target, walls and roofs only
    from.set(player.x, player.y + 1.35, player.z); to.set(tx, ty, tz);
    const d = from.distanceTo(to); if (d < 0.9) return true;
    return P.clearDistance(from, to, P.camObs, 0.04, P.heightAt) >= d - 0.45;
  }
  function candidates() {
    const out = [];
    for (const n of pop ? pop.npcs : []) {
      if (n.tier !== 0 || !n.root.visible) continue;
      const kind = dialogue.has(n.spec.id) ? 'dialogue' : 'ambient';
      out.push({ kind, id: n.spec.id, npc: n, name: n.spec.name, sub: n.spec.role, verb: 'Talk', x: n.pos.x, y: n.pos.y + 1.2, z: n.pos.z, r: TALK_R });
    }
    for (const o of world.objects.values()) if (world.available(o)) out.push({ kind: 'object', id: o.id, name: o.name, sub: '', verb: o.verb, x: o.pos.x, y: o.pos.y, z: o.pos.z, r: o.r });
    for (const f of sources) { try { for (const c of f()) out.push({ kind: 'object', sub: '', ...c }); } catch (e) { /* ignore */ } }   // Q3-B: weighing stations (onAct)
    return out;
  }
  function pick() {
    P.camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    let best = null, bs = -Infinity;
    for (const c of candidates()) {
      const dx = c.x - player.x, dz = c.z - player.z, d = Math.hypot(dx, dz); if (d > c.r) continue;
      const dot = d > 0.01 ? (dx * fwd.x + dz * fwd.z) / d : 1; if (d > 0.9 && dot < 0.3) continue;    // must be roughly in front (close contact always counts)
      if (!visible(c.x, c.y, c.z)) continue;
      const s = (c.prio ?? PRIO[c.kind]) * 1.5 - d - (1 - dot) * 1.5; if (s > bs) { bs = s; best = c; }   // Q3-B: a source may rank like a person (weighing station beside Laksmi)
    }
    return best;
  }
  const v3 = new T.Vector3();
  function place(el, x, y, z) { v3.set(x, y, z).project(P.camera); if (v3.z > 1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) { el.style.display = 'none'; return false; } const r = P.renderer.domElement.getBoundingClientRect(); el.style.left = (r.left + (v3.x + 1) / 2 * r.width) + 'px'; el.style.top = (r.top + (1 - v3.y) / 2 * r.height) + 'px'; return true; }
  let tick = 0;
  function update() {
    const why = blockedWhy(); state.blockedReason = why;
    if (why) { state.focus = null; ui.prompt.style.display = 'none'; return; }
    if (++tick % 3 === 0) state.focus = pick();
    const f = state.focus; if (!f) { ui.prompt.style.display = 'none'; return; }
    const y = f.npc ? f.npc.pos.y + (f.npc.spec.h || 1.7) + 0.32 : f.y + 0.35, x = f.npc ? f.npc.pos.x : f.x, z = f.npc ? f.npc.pos.z : f.z;
    const key = f.kind + f.id + f.verb;
    if (ui.prompt.dataset.key !== key) { ui.prompt.dataset.key = key; ui.prompt.innerHTML = `<kbd>E</kbd><span>${ui.esc(f.verb)} · <b>${ui.esc(f.name)}</b>${f.sub ? ` <i>${ui.esc(f.sub)}</i>` : ''}</span>`; }
    ui.prompt.style.display = 'flex'; if (!place(ui.prompt, x, y, z)) ui.prompt.style.display = 'none';
  }
  function onKey(e) {
    if (e.key.toLowerCase() !== 'e' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
    for (const f of claims) { try { if (f(e)) return; } catch (err) { /* ignore */ } }
    state.presses++;
    if (ui.dialogueOpen) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) ui.continueKey(); return; }
    if (ui.journalOpen) return;
    if (e.repeat) { if (state.focus) { e.preventDefault(); e.stopImmediatePropagation(); } return; }  // a held key never fires a second action
    const why = blockedWhy(); const f = why ? null : (state.focus || pick());
    if (!f) { state.passed++; return; }                                                   // nothing here: leave E to anyone else (the dragon's saddle)
    const now = performance.now(); if (now - state.last < 250) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    state.last = now; e.preventDefault(); e.stopImmediatePropagation(); state.handled++;
    act(f);
  }

  return {
    state, update, pick, candidates, blockedWhy,
    activate(event) {
      if (blockedWhy() || !pick()) return false;
      state.focus = null;
      onKey(event);
      return true;
    },
    addBlocker(f) { blockers.add(f); return () => blockers.delete(f); },
    claimKey(f) { claims.add(f); return () => claims.delete(f); },
    addSource(f) { sources.add(f); return () => sources.delete(f); },
    trigger(id) { const c = candidates().find((x) => x.id === id); if (!c) return false; act(c); return true; },     // tests and tools: act on a named target as if E was pressed in front of it
    
  };
}
