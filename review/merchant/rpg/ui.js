// Merchant Citadel Q2: RPG interface (DOM over the WebGL canvas). Visual language from Q0 (12-ui-concepts.md): warm parchment and ink with a teal
// action colour for paper surfaces (dialogue, ledger), dark translucent glass for the light HUD (prompt, tracker, toasts), Georgia for names and
// titles, system sans for controls. Native <dialog> for modal surfaces (focus kept inside, Esc closes, inert world behind). No backdrop blur.
const CSS = `
.rpg{--paper:#f3e8cf;--paper2:#e9dbbb;--ink:#2a1d12;--ink2:#6b5134;--teal:#1d6b66;--teal2:#14504c;--gold:#b5873a;--glass:rgba(16,20,18,.74);--glassline:rgba(240,222,180,.22);--fg:#f6eedc;--dim:#c9c2b2;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
.rpg-serif{font-family:Georgia,"Iowan Old Style","Times New Roman",serif}
.rpg-hud{position:fixed;z-index:30;color:var(--fg);pointer-events:none}
.rpg-prompt{position:fixed;z-index:31;transform:translate(-50%,-100%);pointer-events:none;display:none;align-items:center;gap:8px;white-space:nowrap;background:var(--glass);border:1px solid var(--glassline);border-radius:999px;padding:4px 14px 4px 4px;color:var(--fg);font:13px/1.2 system-ui,-apple-system,sans-serif}
.rpg-prompt kbd,.rpg-kbd{display:inline-grid;place-items:center;min-width:24px;height:24px;border-radius:6px;background:var(--paper);color:var(--ink);font:700 12px system-ui,sans-serif;box-shadow:inset 0 -2px 0 rgba(0,0,0,.18)}
.rpg-prompt b{font-family:Georgia,serif;font-weight:700;font-size:14px}.rpg-prompt i{font-style:normal;color:var(--dim)}
.rpg-prompt.blocked{opacity:.55}
.rpg-tracker{right:16px;top:16px;max-width:320px;background:var(--glass);border:1px solid var(--glassline);border-radius:10px;padding:10px 14px 11px;display:none}
.rpg-tracker h3{margin:0;font:600 11px/1.2 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#e7c98f}
.rpg-tracker .t{font:700 16px/1.25 Georgia,serif;margin:3px 0 4px}
.rpg-tracker .o{display:flex;gap:8px;align-items:baseline;color:var(--fg)}.rpg-tracker .o:before{content:"";flex:none;width:7px;height:7px;transform:rotate(45deg) translateY(-1px);background:#5fc4bb;border-radius:1px}
.rpg-tracker .w{color:var(--dim);font-size:12.5px;margin:2px 0 0 15px}.rpg-tracker .keys{margin-top:7px;color:var(--dim);font-size:11.5px}
.rpg-toasts{left:50%;top:16px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;width:min(560px,92vw)}
.rpg-toast{background:var(--glass);border:1px solid var(--glassline);border-radius:9px;padding:7px 14px;color:var(--fg);max-width:100%;animation:rpgIn .25s ease-out;text-align:center}
.rpg-toast b{font-family:Georgia,serif}.rpg-toast.quest{border-color:rgba(231,201,143,.7)}.rpg-toast.quest small{display:block;color:#e7c98f;font:600 10.5px system-ui;letter-spacing:.1em;text-transform:uppercase}
.rpg-toast.good{border-color:rgba(95,196,187,.6)}.rpg-toast.bad{border-color:rgba(226,124,96,.7)}.rpg-toast.save{padding:4px 10px;font-size:12px;color:var(--dim)}
@keyframes rpgIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.rpg-toast{animation:none}}
.rpg-dlg{position:fixed;inset:auto 0 18px 0;margin:0 auto;width:min(760px,calc(100vw - 32px));max-height:none;border:0;padding:0;background:transparent;color:var(--ink);overflow:visible}
.rpg-dlg::backdrop{background:linear-gradient(to top,rgba(10,8,5,.42),rgba(10,8,5,0) 45%)}
.rpg-card{background:var(--paper);border:1px solid #c9ad79;border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,.38),inset 0 0 0 4px rgba(255,255,255,.25);padding:16px 20px 12px}
.rpg-dlg .head{display:flex;align-items:baseline;gap:10px;margin-bottom:6px}.rpg-dlg .name{font:700 19px/1.2 Georgia,serif;color:var(--ink)}.rpg-dlg .role{color:var(--ink2);font-size:13px}
.rpg-dlg .text{font:17px/1.5 Georgia,serif;margin:0 0 12px;max-width:66ch;text-wrap:pretty}
.rpg-dlg ol{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.rpg-dlg li button{all:unset;box-sizing:border-box;display:flex;gap:10px;align-items:baseline;width:100%;padding:8px 12px;border-radius:8px;background:rgba(255,255,255,.42);border:1px solid rgba(107,81,52,.22);cursor:pointer;color:var(--ink)}
.rpg-dlg li button:hover,.rpg-dlg li button:focus-visible{background:var(--teal);color:#fff;border-color:var(--teal2)}.rpg-dlg li button:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
.rpg-dlg li button .n{font:700 12px system-ui;opacity:.7;min-width:14px}.rpg-dlg li button .tx{flex:1}
.rpg-dlg li button .tag{font:600 11px system-ui;padding:2px 7px;border-radius:999px;background:rgba(29,107,102,.12);color:var(--teal2);white-space:nowrap}
.rpg-dlg li button:hover .tag,.rpg-dlg li button:focus-visible .tag{background:rgba(255,255,255,.2);color:#fff}
.rpg-dlg li button[aria-disabled=true]{opacity:.55;cursor:not-allowed;background:transparent}.rpg-dlg li button[aria-disabled=true]:hover{background:transparent;color:var(--ink);border-color:rgba(107,81,52,.22)}
.rpg-dlg li button .why{display:block;font-size:12px;color:var(--ink2);font-style:italic;margin-top:2px}
.rpg-dlg .foot{display:flex;justify-content:space-between;gap:12px;margin-top:10px;color:var(--ink2);font-size:12px}
.rpg-dlg.note .text{font-size:16px}
.rpg-jr{border:0;padding:0;background:transparent;width:min(880px,calc(100vw - 32px));max-height:min(620px,calc(100vh - 40px));color:var(--ink);overflow:visible}
.rpg-jr::backdrop{background:rgba(10,8,5,.5)}
.rpg-jr .rpg-card{display:grid;grid-template-rows:auto auto 1fr auto;max-height:min(620px,calc(100vh - 40px));padding:0}
.rpg-jr header{display:flex;justify-content:space-between;align-items:baseline;padding:16px 20px 6px}.rpg-jr header h2{margin:0;font:700 22px Georgia,serif}.rpg-jr header span{color:var(--ink2);font-size:13px}
.rpg-jr nav{display:flex;gap:4px;padding:0 16px;border-bottom:1px solid rgba(107,81,52,.25)}
.rpg-jr nav button{all:unset;cursor:pointer;padding:8px 12px;border-radius:8px 8px 0 0;color:var(--ink2);font-weight:600}.rpg-jr nav button[aria-selected=true]{background:var(--paper2);color:var(--ink);box-shadow:inset 0 -2px 0 var(--teal)}
.rpg-jr nav button:focus-visible{outline:2px solid var(--gold)}
.rpg-jr .body{overflow:auto;padding:14px 20px;min-height:0}
.rpg-jr .grid{display:grid;grid-template-columns:minmax(0,240px) minmax(0,1fr);gap:18px}@media (max-width:640px){.rpg-jr .grid{grid-template-columns:1fr}}
.rpg-jr .ql button{all:unset;display:block;box-sizing:border-box;width:100%;cursor:pointer;padding:7px 10px;border-radius:8px;margin-bottom:4px}.rpg-jr .ql button[aria-current=true]{background:var(--paper2)}
.rpg-jr .ql b{display:block;font:700 15px Georgia,serif}.rpg-jr .ql small{color:var(--ink2)}
.rpg-jr h4{margin:14px 0 6px;font:600 11px system-ui;letter-spacing:.08em;text-transform:uppercase;color:var(--ink2)}
.rpg-jr .qd h3{margin:0 0 4px;font:700 20px Georgia,serif}.rpg-jr .qd p{margin:0 0 8px}
.rpg-jr .obj{list-style:none;margin:0;padding:0;display:grid;gap:4px}.rpg-jr .obj li{display:flex;gap:8px}.rpg-jr .obj li:before{content:"◇";color:var(--teal)}
.rpg-jr .obj li.done{color:var(--ink2);text-decoration:line-through}.rpg-jr .obj li.done:before{content:"◆";text-decoration:none}.rpg-jr .obj li.opt{font-style:italic}.rpg-jr .obj li.sub{margin-left:18px}
.rpg-jr .obj li .w{color:var(--ink2);font-size:12.5px;text-decoration:none}
.rpg-jr .ev{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.rpg-jr .ev article{background:rgba(255,255,255,.45);border:1px solid rgba(107,81,52,.22);border-radius:9px;padding:10px 12px}.rpg-jr .ev article.ded{border-color:var(--teal);box-shadow:inset 3px 0 0 var(--teal)}
.rpg-jr .ev b{font:700 15px Georgia,serif;display:block}.rpg-jr .ev small{color:var(--ink2)}.rpg-jr .ev p{margin:4px 0}
.rpg-jr .rep{display:grid;gap:12px;max-width:520px}.rpg-jr .bar{position:relative;height:10px;border-radius:5px;background:rgba(107,81,52,.18);margin-top:4px}
.rpg-jr .bar i{position:absolute;top:0;bottom:0;border-radius:5px}.rpg-jr .bar:after{content:"";position:absolute;left:50%;top:-3px;bottom:-3px;border-left:1px solid var(--ink2)}
.rpg-jr footer{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 20px;border-top:1px solid rgba(107,81,52,.25);color:var(--ink2);font-size:12px;flex-wrap:wrap}
.rpg-jr footer button,.rpg-btn{all:unset;cursor:pointer;padding:5px 10px;border-radius:7px;border:1px solid rgba(107,81,52,.35);color:var(--ink)}.rpg-jr footer button:hover,.rpg-btn:hover{background:var(--paper2)}
.rpg-mk{position:fixed;z-index:29;pointer-events:none;transform:translate(-50%,-100%);display:none;flex-direction:column;align-items:center;gap:2px;color:#fff;font:600 11px system-ui;text-shadow:0 1px 2px rgba(0,0,0,.7)}
.rpg-mk .d{width:13px;height:13px;transform:rotate(45deg);border:2px solid #fff;border-radius:2px;box-shadow:0 1px 4px rgba(0,0,0,.45)}
.rpg-mk.giver .d{background:#d9a441}.rpg-mk.giver .d:after{content:"!";display:block;transform:rotate(-45deg);color:#2a1d12;font:900 11px/9px system-ui;text-align:center;text-shadow:none}
.rpg-mk.track .d{background:#3fb3a8}.rpg-mk.look .d{background:transparent;width:10px;height:10px;border-color:rgba(255,255,255,.9)}.rpg-mk.done .d{background:#7bc47f}
.rpg-mk.edge .d{background:#3fb3a8}.rpg-mk.edge{transform:translate(-50%,-50%)}
.rpg-devtoggle{position:fixed;right:12px;bottom:12px;z-index:30;opacity:.6;font-size:11px!important;padding:3px 7px!important}
@media (max-width:640px){.rpg-keys{display:none}.rpg-tracker{left:16px;right:16px;max-width:none}}
body.rpg-on #hud,body.rpg-on #stats,body.rpg-on #banner{display:none}body.rpg-on.rpg-dev #hud,body.rpg-on.rpg-dev #stats{display:block}
.rpg-keys{left:50%;bottom:16px;transform:translateX(-50%);white-space:nowrap;color:var(--dim);font-size:12px;background:var(--glass);border:1px solid var(--glassline);border-radius:8px;padding:6px 10px;transition:opacity .6s}
`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function createUi({ engine, content, onChoose, onClose, onJournal, params, root }) {
  const style = document.createElement('style'); style.textContent = CSS; root.append(style);

  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const prompt = el('div', 'rpg-prompt'); const tracker = el('aside', 'rpg-hud rpg-tracker'); tracker.setAttribute('aria-live', 'polite');
  const toasts = el('div', 'rpg-hud rpg-toasts'); toasts.setAttribute('role', 'status');
  const keys = el('div', 'rpg-hud rpg-keys', '<span class="rpg-kbd">E</span> talk / inspect &nbsp; <span class="rpg-kbd">L</span> ledger &nbsp; <span class="rpg-kbd">I</span> bag &nbsp; WASD move · Shift run · Space jump · click for mouse look');
  const dlg = el('dialog', 'rpg-dlg'); dlg.setAttribute('aria-labelledby', 'rpg-dlg-name');
  dlg.innerHTML = '<div class="rpg-card"><div class="head"><span class="name rpg-serif" id="rpg-dlg-name"></span><span class="role"></span></div><p class="text" aria-live="polite"></p><ol></ol><div class="foot"><span>1–4 or click to answer · E continue</span><button type="button" class="review-close">Leave</button></div></div>';
  dlg.querySelector('.review-close').addEventListener('click', () => onClose('button'));
  const jr = el('dialog', 'rpg-jr'); jr.setAttribute('aria-label', "Surveyor's ledger");
  const dev = el('button', 'rpg-devtoggle', 'Dev panel'); dev.type = 'button'; dev.addEventListener('click', () => { document.body.classList.toggle('rpg-dev'); dev.blur(); });
  root.append(prompt, tracker, toasts, keys, dlg, jr);
  setTimeout(() => { keys.style.opacity = '0'; }, 45000);

  // ---------------------------------------------------------------- dialogue window (also used for inspection notes)
  let dlgView = null;
  function renderDialogue(v, note = false) {
    dlgView = v; dlg.classList.toggle('note', note);
    dlg.querySelector('.name').textContent = v.speaker; dlg.querySelector('.role').textContent = v.role || '';
    dlg.querySelector('.text').textContent = note ? v.text : `“${v.text}”`;
    const ol = dlg.querySelector('ol'); ol.innerHTML = '';
    v.choices.forEach((c, i) => {
      const li = el('li'); const b = el('button'); b.type = 'button'; b.dataset.id = c.id; if (!c.enabled) b.setAttribute('aria-disabled', 'true');
      b.innerHTML = `<span class="n">${i + 1}</span><span class="tx">${esc(c.text)}${c.enabled ? '' : `<span class="why">${esc(c.reason)}</span>`}</span>${c.tag ? `<span class="tag">${esc(c.tag)}</span>` : ''}`;
      b.addEventListener('click', () => { if (c.enabled) onChoose(c.id); }); li.append(b); ol.append(li);
    });
    if (!dlg.open) dlg.showModal();
    const first = ol.querySelector('button:not([aria-disabled=true])'); if (first) first.focus({ preventScroll: true });
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); onClose('escape'); });
  dlg.addEventListener('keydown', (e) => {
    if (e.repeat) return; const k = e.key;
    if (k.toLowerCase() === 'e') { e.preventDefault(); continueKey(); return; }
    if (/^[1-9]$/.test(k)) { const c = dlgView?.choices[Number(k) - 1]; if (c && c.enabled) { e.preventDefault(); onChoose(c.id); } return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') { const bs = [...dlg.querySelectorAll('ol button')]; const i = bs.indexOf(document.activeElement); const n = bs[(i + (k === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]; if (n) { e.preventDefault(); n.focus(); } }
  });
  function continueKey() { if (!dlgView) return false; const en = dlgView.choices.filter((c) => c.enabled); if (en.length === 1) { onChoose(en[0].id); return true; } const f = document.activeElement?.closest?.('.rpg-dlg button'); if (f && f.getAttribute('aria-disabled') !== 'true') { f.click(); return true; } return false; }
  function closeDialogue() { dlgView = null; if (dlg.open) dlg.close(); }

  // ---------------------------------------------------------------- journal ("Surveyor's ledger")
  let tab = 'quests', sel = null;
  const repInfo = new Map(content.rep.map((r) => [r.id, r]));
  function journalHtml() {
    const S = engine.state, qs = [...engine.quests.keys()].map((id) => engine.view(id)).filter((v) => ['active', 'completed', 'failed', 'declined'].includes(v.state));
    const active = qs.filter((q) => q.state === 'active'), done = qs.filter((q) => q.state !== 'active');
    if (!sel || !qs.some((q) => q.id === sel)) sel = (active[0] || done[0])?.id || null;
    let body = '';
    if (tab === 'quests') {
      const item = (q) => `<button data-q="${q.id}" aria-current="${q.id === sel}"><b>${esc(q.title)}</b><small>${esc(q.chapter || '')} · ${q.state === 'active' ? (S.tracked === q.id ? 'tracked' : 'active') : q.state}</small></button>`;
      const q = sel ? engine.view(sel) : null;
      const objs = q ? q.objectives.filter((o) => o.state !== 'locked').map((o) => `<li class="${o.state === 'done' ? 'done' : ''} ${o.optional ? 'opt' : ''} ${o.sub ? 'sub' : ''}"><span>${esc(o.text)}${o.optional ? ' (optional)' : ''}${o.failures && o.state !== 'done' ? ` · ${o.failures} wrong answer${o.failures > 1 ? 's' : ''}` : ''}${o.state === 'active' && o.where ? `<br><span class="w">${esc(o.where)}</span>` : ''}</span></li>`).join('') : '';
      body = qs.length ? `<div class="grid"><div class="ql"><h4>Active</h4>${active.map(item).join('') || '<p>None.</p>'}${done.length ? '<h4>Finished</h4>' + done.map(item).join('') : ''}</div>
        <div class="qd">${q ? `<h3>${esc(q.title)}</h3><p>${esc(q.summary)}</p>${q.journal ? `<p><b>Outcome.</b> ${esc(q.journal)}</p>` : ''}<h4>Objectives</h4><ul class="obj">${objs}</ul>${q.state === 'active' && S.tracked !== q.id ? `<p><button class="rpg-btn" data-track="${q.id}">Track this quest</button></p>` : ''}` : ''}</div></div>`
        : '<p>No quests yet. Talk to people; the town has problems.</p>';
    } else if (tab === 'evidence' && ext.evidence) {
      body = ext.evidence.html(esc);                                                          // Q3-B deduction board (rpg/board-ui.js, ?q3=1)
    } else if (tab === 'evidence') {
      const cards = S.clues.map((id) => engine.clues.get(id)).filter(Boolean);
      body = cards.length ? `<div class="ev">${cards.map((c) => `<article class="${c.kind === 'deduction' ? 'ded' : ''}"><small>${c.kind === 'deduction' ? 'Deduction' : 'Clue · ' + esc(c.source || '')}</small><b>${esc(c.title)}</b><p>${esc(c.text)}</p></article>`).join('')}</div>` : '<p>Nothing recorded yet. Inspect things with E and listen to people.</p>';
    } else if (tab === 'bag') {
      const its = Object.entries(S.items).map(([id, n]) => ({ ...engine.items.get(id), n }));
      body = `<p><b>${S.coins}</b> keping</p>` + (its.length ? `<div class="ev">${its.map((i) => `<article><small>${i.category === 'document' ? 'Document' : 'Quest item'}${i.n > 1 ? ' ×' + i.n : ''}</small><b>${esc(i.name)}</b><p>${esc(i.text)}</p></article>`).join('')}</div>` : '<p>Your bag is empty.</p>');
    } else {
      body = `<div class="rep">${content.rep.map((r) => { const v = S.rep[r.id] || 0, w = Math.abs(v) * 10, l = v < 0 ? 50 - w : 50; return `<div><b class="rpg-serif">${esc(r.name)}</b> <span>${v > 0 ? '+' : ''}${v}</span><div class="bar"><i style="left:${l}%;width:${w}%;background:${v < 0 ? '#c0674a' : '#1d6b66'}"></i></div><small>${esc(repInfo.get(r.id).about)}</small></div>`; }).join('')}</div>
        <h4>Progress</h4><p>Progress survives travel and reloads in this tab.</p>`;
    }
    const tabs = [['quests', 'Quests'], ['evidence', 'Evidence'], ['bag', 'Bag'], ['standing', 'Standing']];
    return `<div class="rpg-card"><header><h2>Surveyor's ledger</h2><span>Merchant Citadel</span></header><nav role="tablist">${tabs.map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${n}</button>`).join('')}</nav><div class="body">${body}</div><footer><span class="review-key-hint">L ledger · I bag · Tab switch page · Esc close</span><span>${engine.state.coins} keping</span><button type="button" class="review-close" data-close>Close</button></footer></div>`;
  }
  const ext = { evidence: null };
  function renderJournal() { jr.innerHTML = journalHtml(); if (tab === 'evidence' && ext.evidence) ext.evidence.bind(jr); }
  jr.addEventListener('cancel', (e) => { if (tab === 'evidence' && ext.evidence?.escape()) e.preventDefault(); });
  jr.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-close')) closeJournal();
    else if (b.dataset.tab) { tab = b.dataset.tab; renderJournal(); jr.querySelector(`[data-tab="${tab}"]`)?.focus(); }
    else if (b.dataset.q) { sel = b.dataset.q; renderJournal(); }
    else if (b.dataset.track) { engine.apply([{ do: 'track', quest: b.dataset.track }]); renderJournal(); }
    else if (b.dataset.reset === '1') jr.querySelector('[data-confirm]').hidden = false;
    else if (b.dataset.reset === '0') jr.querySelector('[data-confirm]').hidden = true;
    else if (b.dataset.reset === '2') onJournal('reset');
  });
  jr.addEventListener('keydown', (e) => {
    if (tab === 'evidence' && ext.evidence?.key(e)) return;
    const k = e.key.toLowerCase();
    if ((k === 'l' || k === 'i') && !e.repeat) { e.preventDefault(); if ((k === 'i') !== (tab === 'bag')) { tab = k === 'i' ? 'bag' : 'quests'; renderJournal(); } else closeJournal(); }
    if (k === 'tab') { e.preventDefault(); const order = ['quests', 'evidence', 'bag', 'standing']; tab = order[(order.indexOf(tab) + (e.shiftKey ? 3 : 1)) % 4]; renderJournal(); jr.querySelector(`[data-tab="${tab}"]`)?.focus(); }
  });
  jr.addEventListener('close', () => onJournal('closed'));
  function openJournal(t) { if (t) tab = t; renderJournal(); if (!jr.open) jr.showModal(); jr.querySelector(`[data-tab="${tab}"]`)?.focus(); }
  function closeJournal() { if (jr.open) jr.close(); }

  // ---------------------------------------------------------------- tracker and toasts
  function renderTracker(extra) {
    const S = engine.state, q = S.tracked && engine.view(S.tracked);
    if (!q || q.state !== 'active') { tracker.style.display = 'none'; return; }
    const o = engine.current(S.tracked);
    tracker.innerHTML = `<h3>${esc(q.chapter || 'Quest')}</h3><div class="t">${esc(q.title)}</div>${o ? `<div class="o">${esc(o.text)}</div><div class="w">${esc(o.where || '')}${extra ? ' · ' + esc(extra) : ''}</div>` : ''}<div class="keys"><span class="rpg-kbd" style="min-width:18px;height:18px;font-size:10px">L</span> ledger</div>`;
    tracker.style.display = 'block';
  }
  function toast(html, cls = '', ms = 4200) { const t = el('div', 'rpg-toast ' + cls, html); toasts.append(t); while (toasts.children.length > 4) toasts.firstChild.remove(); setTimeout(() => t.remove(), ms); return t; }

  return {
    prompt, tracker, dlg, jr, toasts, keys,
    showDialogue: (v) => renderDialogue(v, false), showNote: (title, text) => renderDialogue({ speaker: title, role: 'Inspect', text, choices: [{ id: '__end', text: 'Continue', enabled: true }] }, true),
    closeDialogue, continueKey, get dialogueOpen() { return dlg.open; }, get dialogueView() { return dlgView; },
    openJournal, closeJournal, renderJournal, get journalOpen() { return jr.open; }, get journalTab() { return tab; },
    renderTracker, toast, esc, el,
    setEvidenceView(v) { ext.evidence = v; }, get journalTabEl() { return jr; },
  };
}
