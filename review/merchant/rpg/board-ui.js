// Merchant Citadel Q3-B: the deduction board on the ledger's Evidence page (?q3=1). Rules live in rpg/board.js; this file only draws and
// handles input. Same parchment and teal as the Q2 ledger. Card types are told apart by a word and a symbol, never by colour alone.
//   Keyboard: arrows move between cards · Space selects · C connects · 1-4 picks a conclusion · Esc backs out (then closes the ledger).
//   Hints (setting): Off · Nudge (default: the hint line after two wrong picks; cards that fit glow after 3 minutes) · Guided (they glow at once).
const CSS = `
.rpg-bd{display:grid;gap:10px}
.rpg-bd .bd-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.rpg-bd .bd-bar p{margin:0;color:var(--ink2);font-size:12.5px}
.rpg-bd .alert{background:rgba(181,135,58,.16);border:1px solid rgba(181,135,58,.6);border-radius:9px;padding:8px 12px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.rpg-bd .alert b{font-family:Georgia,serif}
.rpg-bd .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:9px}
.rpg-bd .card{all:unset;box-sizing:border-box;cursor:pointer;display:block;position:relative;background:rgba(255,255,255,.5);border:1px solid rgba(107,81,52,.25);border-radius:9px;padding:9px 11px 10px;min-height:44px}
.rpg-bd .card:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
.rpg-bd .card[aria-pressed=true]{border-color:var(--teal);box-shadow:0 0 0 2px var(--teal) inset;background:rgba(29,107,102,.08)}
.rpg-bd .card .ty{display:flex;gap:6px;align-items:center;font:600 10.5px system-ui;letter-spacing:.07em;text-transform:uppercase;color:var(--ink2)}
.rpg-bd .card .ty i{font-style:normal;font-size:13px;letter-spacing:0}
.rpg-bd .card b{display:block;font:700 15px/1.25 Georgia,serif;margin:3px 0 2px}
.rpg-bd .card p{margin:0;font-size:12.5px;line-height:1.4}
.rpg-bd .card small{display:block;color:var(--ink2);font-size:11.5px;margin-top:3px}
.rpg-bd .card.deduction{box-shadow:inset 3px 0 0 var(--teal)}.rpg-bd .card.theory{box-shadow:inset 3px 0 0 #b5873a;background:rgba(181,135,58,.08)}
.rpg-bd .card.measurement .ty i{color:#8a6427}
.rpg-bd .card .tag{display:inline-block;font:600 10.5px system-ui;border-radius:999px;padding:1px 7px;margin-left:auto}
.rpg-bd .card.theory .tag{background:#b5873a;color:#fff}.rpg-bd .card.deduction .tag{background:var(--teal);color:#fff}
.rpg-bd .card.challenged .tag:before{content:"! "}.rpg-bd .card .tag{background:#6b5134;color:#fff}
.rpg-bd select{color:var(--ink);background:rgba(255,255,255,.6);border:1px solid rgba(107,81,52,.35);border-radius:6px;padding:2px 4px}   
.rpg-bd .card.revised{opacity:.72}.rpg-bd .card.revised b,.rpg-bd .card.revised p{text-decoration:line-through;text-decoration-color:rgba(107,81,52,.7)}
.rpg-bd .card.revised small.rv{text-decoration:none;color:var(--ink);font-style:italic}
.rpg-bd .card.fits{animation:rpgGlow 2.4s ease-in-out infinite}
@keyframes rpgGlow{0%,100%{box-shadow:0 0 0 0 rgba(95,196,187,0)}50%{box-shadow:0 0 0 3px rgba(95,196,187,.55)}}
@media (prefers-reduced-motion:reduce){.rpg-bd .card.fits{animation:none;outline:2px dashed rgba(29,107,102,.6)}}
.rpg-bd .tray{position:sticky;bottom:-14px;background:var(--paper2);border:1px solid rgba(107,81,52,.3);border-radius:10px;padding:10px 12px;display:grid;gap:8px}
.rpg-bd .tray .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:space-between}
.rpg-bd .tray ol{margin:0;padding:0;list-style:none;display:grid;gap:5px}
.rpg-bd .tray ol button{all:unset;box-sizing:border-box;cursor:pointer;display:flex;gap:9px;width:100%;min-height:40px;align-items:center;padding:6px 10px;border-radius:8px;background:rgba(255,255,255,.55);border:1px solid rgba(107,81,52,.25)}
.rpg-bd .tray ol button:hover,.rpg-bd .tray ol button:focus-visible{background:var(--teal);color:#fff}
.rpg-bd .tray ol button .n{font:700 12px system-ui;opacity:.7}
.rpg-bd .res{margin:0;font-size:13.5px}.rpg-bd .res.good{color:var(--teal2)}.rpg-bd .res.bad{color:#9c4a30}
.rpg-bd .res b{font-family:Georgia,serif}
.rpg-bd select{font:inherit;font-size:12px;padding:3px 6px;border-radius:6px;border:1px solid rgba(107,81,52,.35);background:var(--paper)}
`;
const SYM = { statement: '“', record: '▤', measurement: '⚖', observation: '◎', deduction: '◆', theory: '◇' };
const WORD = { statement: 'Statement', record: 'Record', measurement: 'Measurement', observation: 'Observation', deduction: 'Deduction', theory: 'Theory' };

export function installBoardUi({ engine, board, ui, top = null, root, storage }) {
  const style = document.createElement('style'); style.textContent = CSS; root.append(style);
  const settings = (() => { try { return { hints: 'nudge', ...JSON.parse(storage.getItem('arnan:atlas:q3:board') || '{}') }; } catch (e) { return { hints: 'nudge' }; } })();
  const st = { sel: [], offers: null, result: null, focus: null };
  const since = new Map();                                                                 // rule -> first time all its cards were held (Nudge)
  const esc = ui.esc;

  function fits() {
    if (settings.hints === 'off') return new Set();
    const now = performance.now(), out = new Set();
    for (const o of board.open()) { if (!since.has(o.result)) since.set(o.result, now); if (settings.hints === 'guided' || now - since.get(o.result) > 180000) o.cards.forEach((c) => out.add(c)); }
    return out;
  }
  function cardHtml(c, glow) {
    const tag = c.type === 'theory' ? (c.status === 'challenged' ? 'challenged' : c.status === 'revised' ? 'revised' : '') : c.status === 'revised' ? 'revised' : '';   // the type word already names the card; the tag only adds its state
    const sel = st.sel.includes(c.id);
    const extra = c.status === 'revised' ? `<small class="rv">Revised: ${esc(c.revisedTitle)}</small>` : c.status === 'challenged' ? `<small>Challenged by ${c.challengers.map((x) => esc(board.titleOf(x))).join(', ')}</small>` : c.source ? `<small>${esc(c.source)}</small>` : c.setName ? `<small>${esc(c.itemName)} · ${esc(c.setName)}</small>` : '';
    const label = `${WORD[c.type]}${tag ? ', ' + tag : ''}: ${c.title}. ${c.text}${sel ? ' Selected.' : ''}`;
    return `<button type="button" class="card ${c.type} ${c.status} ${glow ? 'fits' : ''}" data-card="${esc(c.id)}" aria-pressed="${sel}" aria-label="${esc(label)}"><span class="ty"><i aria-hidden="true">${SYM[c.type]}</i>${WORD[c.type]}${tag ? `<span class="tag">${tag}</span>` : ''}</span><b>${esc(c.title)}</b><p>${esc(c.text)}</p>${extra}</button>`;
  }
  function html() {
    const cards = board.cards(), glow = fits();
    const ch = board.challenges();
    const alert = ch.length ? `<div class="alert" role="note"><span><b>!</b> ${ch.map((c) => `<b>${esc(board.titleOf(c.id))}</b> is challenged by ${c.by.map((x) => esc(board.titleOf(x))).join(' and ')}`).join('; ')}.</span><button class="rpg-btn" data-revise="${esc(ch[0].id)}">Revise…</button></div>` : '';
    const selTitles = st.sel.map((id) => esc(board.titleOf(id)));
    let tray = '';
    if (st.sel.length || st.result) {
      const offers = st.offers?.kind === 'offers' ? `<ol>${st.offers.offers.map((t, i) => `<li><button data-pick="${i}"><span class="n">${i + 1}</span><span>${esc(t)}</span></button></li>`).join('')}</ol>` : '';
      const res = st.result ? `<p class="res ${st.result.good ? 'good' : 'bad'}" role="status">${st.result.html}</p>` : '';
      tray = `<div class="tray"><div class="row"><span>${st.sel.length ? 'Connecting: ' + selTitles.join(' + ') : 'Select two or three cards.'}</span><span><button class="rpg-btn" data-connect="1" ${st.sel.length < 2 ? 'disabled' : ''}>Connect <span class="rpg-kbd" style="height:18px;min-width:18px;font-size:10px">C</span></button> <button class="rpg-btn" data-clear="1">Clear</button></span></div>${offers}${res}</div>`;
    }
    const help = `<div class="bd-bar"><p>Select two or three cards and connect them. ↓ from the tab enters the cards · arrows move · Space selects · C connects · 1–4 picks · Esc backs out.</p><label style="font-size:12px;color:var(--ink2)">Hints <select data-hints><option value="off"${settings.hints === 'off' ? ' selected' : ''}>Off</option><option value="nudge"${settings.hints === 'nudge' ? ' selected' : ''}>Nudge</option><option value="guided"${settings.hints === 'guided' ? ' selected' : ''}>Guided</option></select></label></div>`;
    const topHtml = top ? top.html(esc) : '';                                               // Q3-C: Dewi's stream chart above the cards
    return `<div class="rpg-bd">${help}${topHtml}${alert}${cards.length ? `<div class="cards" role="group" aria-label="Evidence cards">${cards.map((c) => cardHtml(c, glow.has(c.id))).join('')}</div>` : '<p>Nothing recorded yet. Inspect things with E, listen to people and weigh things.</p>'}${tray}</div>`;
  }
  let jrEl = null;
  function rerender() { ui.renderJournal(); }
  function bind(jr) {
    jrEl = jr;
    jr.querySelector('.rpg-bd')?.addEventListener('click', onClick);
    top?.bind(jr, rerender);
    jr.querySelector('[data-hints]')?.addEventListener('change', (e) => { settings.hints = e.target.value; try { storage.setItem('arnan:atlas:q3:board', JSON.stringify(settings)); } catch (x) { /* ignore */ } st.focus = '[data-hints]'; rerender(); });
    if (st.focus) { jr.querySelector(st.focus)?.focus({ preventScroll: true }); st.focus = null; }
  }
  const cssId = (id) => `[data-card="${id}"]`;
  function toggle(id) { const i = st.sel.indexOf(id); if (i >= 0) st.sel.splice(i, 1); else { if (st.sel.length >= 3) st.sel.shift(); st.sel.push(id); } st.offers = null; st.result = null; st.focus = cssId(id); rerender(); }
  function connect() {
    if (st.sel.length < 2) { st.result = { good: false, html: 'Select two or three cards first.' }; rerender(); return; }
    const o = board.offers(st.sel); st.offers = o;
    st.result = o.kind === 'offers' ? null : { good: o.kind === 'known', html: esc(o.why) };
    st.focus = o.kind === 'offers' ? '[data-pick="0"]' : '[data-connect]'; rerender();
  }
  function pick(i) {
    if (st.offers?.kind !== 'offers') return;
    const r = board.connect(st.sel, i);
    if (r.kind === 'wrong') { st.result = { good: false, html: `That does not follow. ${esc(r.why)}${r.hint && settings.hints !== 'off' ? `<br><i>Hint: ${esc(r.hint)}</i>` : ''}` }; st.focus = `[data-pick="${i}"]`; }
    else if (r.kind === 'deduction' || r.kind === 'theory') {
      st.result = { good: true, html: `${r.kind === 'theory' ? 'Theory' : 'Deduction'}: <b>${esc(r.title)}</b>. ${esc(r.because)}${r.revised ? ` <br><i>Revised: ${esc(board.titleOf(r.revised))} no longer holds.</i>` : ''}` };
      st.sel = []; st.offers = null; st.focus = cssId(r.id);
    } else { st.result = { good: false, html: esc(r.why || '') }; st.offers = null; }
    rerender();
  }
  function onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.card) toggle(b.dataset.card);
    else if (b.dataset.connect) connect();
    else if (b.dataset.clear) { st.sel = []; st.offers = null; st.result = null; st.focus = '.card'; rerender(); }
    else if (b.dataset.pick) pick(+b.dataset.pick);
    else if (b.dataset.revise) { const c = board.challenges().find((x) => x.id === b.dataset.revise); st.sel = [c.id, c.by[0]]; st.offers = null; st.result = { good: false, html: `Selected <b>${esc(board.titleOf(c.id))}</b> and what challenges it. Add the card that explains the change, then connect.` }; st.focus = cssId(c.by[0]); rerender(); }
  }
  // keys while the Evidence page is open; returns true when handled (the ledger then ignores the key)
  function key(e) {
    if (e.target.matches?.('select')) return false;
    const k = e.key;
    if (k === ' ' && e.target.dataset?.card) { e.preventDefault(); toggle(e.target.dataset.card); return true; }
    if ((k === 'c' || k === 'C') && !e.repeat) { e.preventDefault(); connect(); return true; }
    if (/^[1-4]$/.test(k) && st.offers?.kind === 'offers') { e.preventDefault(); pick(+k - 1); return true; }
    if (k === 'ArrowDown' && (e.target.dataset?.tab || e.target.closest?.('.bd-bar,.alert'))) { const c = jrEl.querySelector('.card'); if (c) { e.preventDefault(); c.focus(); return true; } }
    if (k === 'ArrowUp' && e.target.closest?.('.cards') && [...jrEl.querySelectorAll('.card')].indexOf(e.target) === 0) { e.preventDefault(); jrEl.querySelector('[data-tab="evidence"]')?.focus(); return true; }
    if (/^Arrow/.test(k) && e.target.closest?.('.cards')) {
      const cs = [...jrEl.querySelectorAll('.card')], i = cs.indexOf(e.target); if (i < 0) return false;
      const cols = Math.max(1, Math.round(jrEl.querySelector('.cards').clientWidth / (cs[0].offsetWidth + 9)));
      const j = k === 'ArrowRight' ? i + 1 : k === 'ArrowLeft' ? i - 1 : k === 'ArrowDown' ? i + cols : i - cols;
      if (cs[j]) { e.preventDefault(); cs[j].focus(); } return true;
    }
    return false;
  }
  function escape() { if (st.offers || st.result || st.sel.length) { st.offers = null; st.result = null; st.sel = []; st.focus = '.card'; rerender(); return true; } return false; }
  const view = { html, bind, key, escape, state: st, settings, setTop(t) { top = t; } };
  ui.setEvidenceView(view);
  return view;
}
