const movementKeys = ['w', 'a', 's', 'd', 'q', 'r', 'k', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
const actionKeys = {' ': 'jump', j: 'attack', c: 'dodge'};

export function createInput(canvas, host, onPause, route = {}) {
  const keys = new Set(), touch = new Set(), actions = new Set();
  const abort = new AbortController(), opts = {signal: abort.signal};
  const coarse = matchMedia('(any-pointer: coarse)');
  const stick = host.querySelector('[data-touch-stick]');
  const buttons = host.querySelectorAll('[data-touch-key]');
  const held = new Map();
  let drag, steering;

  const input = {
    keys, touch, yaw: 0, pitch: .19, enabled: true,
    get touchMode() { return coarse.matches; },
    updateCamera(dt) {
      if (input.enabled) input.yaw += (Number(keys.has('q')) - Number(keys.has('r'))) * 1.7 * dt;
    },
    consumeActions() {
      const result = new Set(actions);
      actions.clear();
      return result;
    },
    clear() {
      keys.clear();
      touch.clear();
      actions.clear();
      drag = steering = null;
      stick.style.removeProperty('--stick-x');
      stick.style.removeProperty('--stick-y');
      for (const button of held.values()) delete button.dataset.held;
      held.clear();
    },
    destroy() { abort.abort(); input.clear(); },
  };
  function handleDown(event, source) {
    route.keyDown?.(event);
    if (event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    if (Object.hasOwn(actionKeys, key)) {
      event.preventDefault();
      if (!event.repeat) actions.add(actionKeys[key]);
    } else if (key === 'escape') {
      event.preventDefault();
      if (!event.repeat) onPause();
    } else if (movementKeys.includes(key)) {
      event.preventDefault();
      source.add(key);
    }
  }
  const available = () => input.enabled && !host.hidden && !document.querySelector('dialog[open]');
  addEventListener('keydown', event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.target.isContentEditable ||
      document.querySelector('[data-site-header][data-menu-open="true"]') || !available() ||
      event.target.closest?.('button,a,input,select,textarea,[contenteditable=true]')) return;
    handleDown(event, keys);
  }, opts);
  addEventListener('keyup', event => {
    const key = event.key.toLowerCase();
    keys.delete(key);
    if (![...held.values()].some(button => button.dataset.touchKey === key)) route.keyUp?.(event);
  }, opts);

  canvas.addEventListener('pointerdown', event => {
    if (!available() || drag) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY};
    canvas.setPointerCapture(event.pointerId);
    canvas.focus({preventScroll: true});
  }, opts);
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    input.yaw -= (event.clientX - drag.x) * .004;
    input.pitch = Math.max(-.2, Math.min(.9, input.pitch + (event.clientY - drag.y) * .004));
    drag.x = event.clientX;
    drag.y = event.clientY;
  }, opts);
  const releases = ['pointerup', 'pointercancel', 'lostpointercapture'];
  for (const type of releases) canvas.addEventListener(type, event => {
    if (drag?.id === event.pointerId) drag = null;
  }, opts);

  function updateStick(x, y) {
    const length = Math.hypot(x, y);
    const radius = stick.clientWidth * .32;
    const scale = length > radius ? radius / length : 1;
    stick.style.setProperty('--stick-x', x * scale + 'px');
    stick.style.setProperty('--stick-y', y * scale + 'px');
    const threshold = Math.max(radius * .22, length * .38);
    for (const [key, offset] of [['w', -y], ['s', y], ['a', -x], ['d', x]]) {
      if (offset > threshold) touch.add(key);
      else touch.delete(key);
    }
  }
  stick.addEventListener('pointerdown', event => {
    if (!available() || steering || event.button !== 0) return;
    event.preventDefault();
    const rect = stick.getBoundingClientRect();
    steering = {id: event.pointerId, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2};
    stick.setPointerCapture(event.pointerId);
    updateStick(event.clientX - steering.x, event.clientY - steering.y);
  }, opts);
  stick.addEventListener('pointermove', event => {
    if (steering?.id === event.pointerId) updateStick(event.clientX - steering.x, event.clientY - steering.y);
  }, opts);
  for (const type of releases) stick.addEventListener(type, event => {
    if (steering?.id !== event.pointerId) return;
    steering = null;
    updateStick(0, 0);
  }, opts);

  function buttonEvent(button) {
    return {
      key: button.dataset.touchKey, target: button, repeat: false, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() {},
    };
  }
  function release(button) {
    const event = buttonEvent(button);
    touch.delete(event.key);
    route.keyUp?.(event);
  }
  for (const button of buttons) {
    button.addEventListener('pointerdown', event => {
      if (!available() || event.button !== 0 || button.dataset.held) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      held.set(event.pointerId, button);
      button.dataset.held = 'true';
      handleDown(buttonEvent(button), touch);
    }, opts);
    for (const type of releases) button.addEventListener(type, event => {
      if (held.get(event.pointerId) !== button) return;
      held.delete(event.pointerId);
      delete button.dataset.held;
      release(button);
    }, opts);
    button.addEventListener('click', event => {
      if (event.detail !== 0 || !available()) return;
      handleDown(buttonEvent(button), touch);
      release(button);
    }, opts);
  }
  function updateTouchMode() {
    host.dataset.touch = String(input.touchMode);
    if (!input.touchMode) route.clear?.();
  }
  coarse.addEventListener('change', updateTouchMode, opts);
  host.dataset.touch = String(input.touchMode);
  return input;
}
