// Adventure HUD, "Horizon" direction: region name, a compass ribbon with landmark markers, an arrival title card and fading key hints.
// It is the default; ?ui=classic returns null so the page keeps the previous HUD (style.css only), which is the rollback switch.
// The module only shows state the host hands it (region, Merchant load state, control context, camera and positions); it owns no game rules.

const ICON = {
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path class="wave" d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/><path class="mute" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5.5" width="3.6" height="13" rx=".8"/><rect x="13.9" y="5.5" width="3.6" height="13" rx=".8"/></svg>',
  exit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 4.5h5v15h-5"/><path d="M10 8l-4 4 4 4M6.5 12H16"/></svg>',
};

// Key hints per control context. Same keys as the current hint line, split into key and action so each direction can lay them out.
const KEYS = {
  transit: [['WASD', 'Move'], ['Shift', 'Run'], ['Space', 'Jump'], ['Drag', 'Look']],
  merchant: [['WASD', 'Move'], ['Shift', 'Run'], ['Space', 'Jump'], ['Drag', 'Look'], ['L', 'Ledger'], ['I', 'Bag']],
  blade: [['WASD', 'Move'], ['X', 'Draw or stow'], ['J', 'Attack'], ['F', 'Heavy'], ['K', 'Guard (hold)'], ['C', 'Roll']],
  staff: [['WASD', 'Move'], ['X', 'Ready staff'], ['J', 'Cast (hold)'], ['C', 'Roll']],
  mounted: [['W S', 'Walk'], ['A D', 'Turn'], ['Space', 'Take off'], ['E', 'Dismount'], ['J', 'Fire (hold)']],
  flying: [['W', 'Faster'], ['S', 'Brake'], ['A D', 'Turn'], ['Space', 'Climb'], ['C', 'Descend'], ['Shift', 'Boost'], ['F', 'Land'], ['J', 'Fire (hold)'], ['G', 'Hunting glide']],
  landing: [['F', 'Cancel landing']],
};

const STATUS = {
  loading: 'Merchant Citadel is loading',
  'collision-ready': 'Merchant Citadel is almost ready',
  failed: 'Merchant Citadel did not load. Reload the page to try again.',
};

const el = (tag, cls, html = '') => Object.assign(document.createElement(tag), {className: cls, innerHTML: html});
const wrap = deg => ((deg % 360) + 540) % 360 - 180;

export function createHud(stage, choice) {
  if (choice === 'classic') {delete stage.dataset.ui; return null;}
  stage.dataset.ui = 'horizon';

  // Icons in the three header controls; the visible or visually hidden label keeps the accessible name.
  for (const [selector, icon] of [['#sound', 'sound'], ['#pause', 'pause'], ['nav a', 'exit']]) {
    const node = stage.querySelector(selector), text = node.textContent.trim();
    node.innerHTML = ICON[icon] + '<span class="hud-label"></span>';
    node.querySelector('.hud-label').textContent = text;
    node.title = text === 'Portfolio' ? 'Leave the game for the portfolio' : text;
  }
  const panelButton = document.querySelector('#panel form button');
  if (panelButton) panelButton.textContent = 'Keep exploring';

  const keys = el('div', 'hud-keys');
  keys.setAttribute('role', 'note');
  keys.setAttribute('aria-label', 'Controls');
  const status = el('p', 'hud-status');
  status.setAttribute('role', 'status');
  const arrival = el('div', 'hud-arrival');
  arrival.setAttribute('aria-hidden', 'true');
  const loading = el('div', 'hud-loading', '<b>Transit Kingdom</b><span>Loading the island</span><i></i>');
  loading.setAttribute('aria-hidden', 'true');
  const compass = el('div', 'hud-compass', '<div class="hud-ticks"></div><div class="hud-marks"></div><span class="hud-centre"></span>');
  compass.setAttribute('aria-hidden', 'true');
  stage.querySelector('#field').append(status);
  stage.append(keys, arrival, loading, compass);

  // Compass: three turns of ticks so the strip never runs out while it slides; one transform per frame.
  const ticks = compass.querySelector('.hud-ticks'), marks = compass.querySelector('.hud-marks');
  const names = {0: 'N', 90: 'E', 180: 'S', 270: 'W'};
  let tickHtml = '';
  for (let d = -360; d < 720; d += 15) {
    const n = names[(d + 720) % 360];
    tickHtml += `<span style="--d:${d + 360}" class="${n ? 'major' : d % 45 ? '' : 'mid'}">${n ?? ''}</span>`;
  }
  ticks.innerHTML = tickHtml;
  let ppd = 2, half = 200;
  const measure = () => {half = compass.clientWidth / 2; ppd = compass.clientWidth / 180; compass.style.setProperty('--ppd', ppd + 'px');};
  addEventListener('resize', measure);

  let targets = [], markEls = new Map(), keyContext = '', lastTitle = '', readyAt = 0, hintUntil = 0, arrivalTimer = 0;
  let lastHeading = NaN, lastRegion = '';

  function setKeys(context) {
    keyContext = context;
    keys.replaceChildren(...(KEYS[context] ?? []).map(([key, action]) => {
      const item = el('span', 'hud-key');
      item.append(Object.assign(document.createElement('kbd'), {textContent: key}), Object.assign(document.createElement('span'), {textContent: action}));
      return item;
    }));
    keys.hidden = !KEYS[context];
    hintUntil = performance.now() + 9000;
  }

  function announce(title) {
    arrival.textContent = title;
    arrival.classList.remove('show');
    void arrival.offsetWidth;
    arrival.classList.add('show');
    clearTimeout(arrivalTimer);
    arrivalTimer = setTimeout(() => arrival.classList.remove('show'), 3400);
  }

  return {
    copy: {pause: ['Paused', 'Your position is kept if you reload this tab.']},
    // Live targets: {id, label, pos:{x,z}, show(region, mounted)}. pos objects may be live Vector3s.
    track(list) {
      targets = list;
      marks.replaceChildren();
      markEls = new Map(list.map(t => {
        const m = el('span', 'hud-mark', '<i></i><b></b><small></small>');
        m.dataset.id = t.id;
        m.querySelector('b').textContent = t.label;
        marks.append(m);
        return [t.id, m];
      }));
      measure();
    },
    // Every 120 ms from the host's label update.
    tick({title, merchant, context, ready}) {
      const now = performance.now();
      if (ready && !readyAt) {readyAt = now; hintUntil = now + 14000; measure();}
      if (context !== keyContext) setKeys(context);
      if (title !== lastTitle) {
        if (readyAt && lastTitle) announce(title);
        lastTitle = title;
      }
      const message = STATUS[merchant] ?? '';
      if (status.textContent !== message) status.textContent = message;
      stage.dataset.hints = now < hintUntil ? 'shown' : 'quiet';
    },
    // Every frame: camera heading and bearings to the tracked landmarks. Reads camera.matrixWorld, allocates nothing.
    frame(camera, player, region, mounted) {
      if (!targets.length) return;
      const e = camera.matrixWorld.elements, fx = -e[8], fz = -e[10];
      const heading = (Math.atan2(fx, -fz) * 180 / Math.PI + 360) % 360;
      const regionChanged = region !== lastRegion;
      lastRegion = region;
      for (const t of targets) {
        const m = markEls.get(t.id), visible = t.show(region, mounted);
        if (m.hidden !== !visible) m.hidden = !visible;
        if (!visible) continue;
        const dx = t.pos.x - player.x, dz = t.pos.z - player.z, dist = Math.hypot(dx, dz);
        const rel = wrap(Math.atan2(dx, -dz) * 180 / Math.PI - heading);
        const x = Math.max(-half * .8, Math.min(half * .8, rel * ppd));
        m.style.transform = `translateX(${x.toFixed(1)}px)`;
        const near = Math.abs(rel) < 14;
        if (m.classList.contains('near') !== near) m.classList.toggle('near', near);
        const edge = Math.abs(rel * ppd) > half * .8;
        if (m.classList.contains('edge') !== edge) m.classList.toggle('edge', edge);
        const label = dist < 1000 ? Math.round(dist) + ' m' : (dist / 1000).toFixed(1) + ' km';
        const small = m.querySelector('small');
        if (small.textContent !== label) small.textContent = label;
      }
      if (Math.abs(heading - lastHeading) > .15 || regionChanged) {
        lastHeading = heading;
        ticks.style.transform = `translateX(${(half - (heading + 360) * ppd).toFixed(1)}px)`;
      }
    },
  };
}
