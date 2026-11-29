// Merchant Citadel: third-person chase camera, low and close behind the shoulder (owner request after P3-C: "like GTA, not from almost above").
// Preview-side only: assets/js/urban-atlas/camera.js is NOT edited. This module takes over the update/reset/handoff of the shared follow camera
// object (same PerspectiveCamera, same clearance test against the same camera obstacles), so the dragon, the tests and every caller keep working.
//   ?cam=classic        the shared follow camera exactly as before (11.8 m back, ~6 m up)
//   ?cdist= ?cpivot= ?cside= ?celev= ?cfov= ?clook= ?cwhisker= ?cease=   tuning (metres / radians / degrees); every value is clamped to LIMITS below
//   ?mouselook=0        no pointer-lock mouse look (drag-to-look of the shared input still works); ?msens= radians per pixel
//
// Geometry: an orbit around a pivot at the shoulder (1.6 m above the feet, 0.45 m to the right of the body), 4.4 m away, about 9 degrees above
// horizontal at the default pitch. Mouse / drag pitch (-0.2 ... 0.9, the shared input's range) maps to -8 ... +40 degrees. When something is behind
// the player the boom shortens fast and recovers slowly (same rule as the shared camera) but never lifts to a top-down view.
//
// Final hardening (owner, 2026-11-25):
//   * No forced minimum boom: the boom is the free length. If the free length is under COMFORT (1.3 m) the camera first tries a higher elevation
//     (smoothed, up to ~+57 degrees, the pitch only; movement still follows input.yaw), and only then shortens toward the shoulder. Below 0.9 m the
//     character fades out (state.hide) so the lens never sits inside an opaque body.
//     (Final navigation pass, for the record: the segment re-verification CORRECTS the pose, the four-corner near-plane test only DETECTS and counts (`checks.nearViolations`); it does not move the camera.
//     No reproducible near-plane failure exists: 4 000 random poses over the island gave 0 violations, so no extra fallback was added.)
//   * The final position (after the ground clamp) is re-verified against the same solids the boom used, plus the four near-plane corners; a failed
//     check pulls the camera in along the boom, so the camera is never placed inside a solid. state.checks counts what the verification did.
//   * Query values are clamped (LIMITS); a clamped value is listed in state.clamped.
//   * handoff() keeps the current boom length and shoulder side (a squeezed camera recovers smoothly instead of jumping to 4.4 m).
//   * Pointer lock: left click without a drag, mouse pointers only, never while the dragon is mounted or the input is disabled; per-event movement is capped.
import { clearDistance as solidClearance } from '../../assets/js/urban-atlas/collision.js?v=40';

const LIMITS = { cdist: [1.5, 8], cpivot: [0.8, 2.4], cside: [0, 0.9], celev: [-0.1, 0.6], clook: [0, 1.2], cwhisker: [0, 2.5], cease: [1, 30], cfov: [40, 90], msens: [0.0008, 0.006] };
const COMFORT = 1.3, HIDE_FROM = 0.9, HIDE_TO = 0.35, LIFTS = [0.2, 0.4, 0.6, 0.8, 1.0], ELEV_MAX = 1.2, MARGIN = 0.28, RUN_WHISKER = 1.0, EASE_MAX_SPEED = 20, SLACK = 0.22;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// The shared camera test (urban-atlas/collision.js clearDistance) treats every solid as an axis-aligned box. 48 of the 462 camera solids are rotated
// buildings whose o.w / o.d are the ENCLOSING axis-aligned box of the rotated rectangle (o.oriented holds the true rectangle), so the voids at the
// corners of that box are "solid" for the camera but free for the player (the player test honours o.oriented). A player standing in such a void had
// a shoulder pivot inside a solid and the old forced 0.55 m minimum boom hid it. For the chase camera the rotated solids are now tested as the true
// rotated rectangle (same padding); the axis-aligned ones still go through the shared test unchanged. ?camobb=aabb restores the shared behaviour.
export function splitObstacles(list) { const plain = [], rot = []; for (const o of list) (o.oriented ? rot : plain).push(o); return { src: list, plain, rot }; }
export function orientedClear(a, b, rot, pad) {              // free length along a -> b against rotated rectangles (slab test in each rectangle's frame), full length when nothing is hit
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len = Math.hypot(dx, dy, dz); let nearest = 1;
  for (const o of rot) {
    const r = o.oriented, c = Math.cos(r.rotation), s = Math.sin(r.rotation), ox = a.x - o.x, oz = a.z - o.z;
    const org = [ox * c - oz * s, a.y, ox * s + oz * c], del = [dx * c - dz * s, dy, dx * s + dz * c];
    const lo = [-r.w / 2 - pad, o.minY ?? -0.2, -r.d / 2 - pad], hi = [r.w / 2 + pad, o.h + pad, r.d / 2 + pad]; let enter = 0, leave = 1;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(del[i]) < 1e-7) { if (org[i] < lo[i] || org[i] > hi[i]) { enter = 2; break; } }
      else { let t0 = (lo[i] - org[i]) / del[i], t1 = (hi[i] - org[i]) / del[i]; if (t0 > t1) [t0, t1] = [t1, t0]; enter = Math.max(enter, t0); leave = Math.min(leave, t1); }
    }
    if (enter <= leave && enter >= 0 && enter <= 1) nearest = Math.min(nearest, enter);
  }
  return len * nearest;
}

export function installChaseCamera(T, follow, { params, clearance, heightAt, canvas, input, canLook = () => true }) {   // eslint-disable-line no-param-reassign
  const mode = params.get('cam') || 'chase';
  if (mode === 'classic') { follow.mode = 'classic'; return null; }
  const clamped = [];
  const num = (k, d) => { if (!params.has(k)) return d; const raw = Number(params.get(k)); if (!Number.isFinite(raw)) { clamped.push(k + '=NaN'); return d; } const [lo, hi] = LIMITS[k]; const v = clamp(raw, lo, hi); if (v !== raw) clamped.push(k + ':' + raw + '->' + v); return v; };
  const cfg = { dist: num('cdist', 4.4), pivot: num('cpivot', 1.6), side: num('cside', 0.45), elev0: num('celev', 0.16), pitchGain: 0.75, lookUp: num('clook', 0.45), whisker: num('cwhisker', 1.2), ease: num('cease', 7), fov: num('cfov', 60), min: 0.55, ground: 0.35, sens: num('msens', 0.0024) };
  const obbMode = params.get('camobb') !== 'aabb'; let splitCache = null;
  const baseClearance = clearance;                                          // ground test + axis-aligned solids (shared implementation)
  clearance = (a, b, list, pad) => {
    if (!obbMode) return baseClearance(a, b, list, pad);
    if (!splitCache || splitCache.src !== list || splitCache.n !== list.length) { splitCache = splitObstacles(list); splitCache.n = list.length; }
    const c1 = baseClearance(a, b, splitCache.plain, pad); if (!splitCache.rot.length) return c1;
    return Math.min(c1, orientedClear(a, b, splitCache.rot, pad === undefined ? MARGIN : pad));
  };
  const solidOnly = (a, b, list, pad) => { if (!obbMode) return solidClearance(a, b, list, pad); if (!splitCache || splitCache.src !== list || splitCache.n !== list.length) { splitCache = splitObstacles(list); splitCache.n = list.length; } return Math.min(solidClearance(a, b, splitCache.plain, pad), orientedClear(a, b, splitCache.rot, pad)); };
  const camera = follow.camera, head = new T.Vector3(), pivot = new T.Vector3(), desired = new T.Vector3(), back = new T.Vector3(), look = new T.Vector3(), wtip = new T.Vector3(), corner = new T.Vector3(), seg = new T.Vector3();
  const WHISKERS = [[1, 0], [-1, 0], [0.7, 0.5], [-0.7, 0.5], [0, 0.6]];
  camera.fov = cfg.fov; camera.updateProjectionMatrix();
  let first = true, distance = cfg.dist, side = cfg.side, followY = null, lift = 0, speed = 0, yawVel = 0, lastYaw = 0; const lastP = new T.Vector3();
  const state = { mode: 'chase', cfg, distance: cfg.dist, side: cfg.side, elev: cfg.elev0, lift: 0, available: cfg.dist, soft: cfg.dist, hide: 0, clamped, checks: { frames: 0, groundRepairs: 0, pullIns: 0, nearViolations: 0, lifts: 0, squeezed: 0 }, locked: false };
  const classic = { update: follow.update, reset: follow.reset, handoff: follow.handoff };
  const smoothstep01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

  function dirFor(yaw, e) { const c = Math.cos(e); back.set(Math.sin(yaw) * c, Math.sin(e), Math.cos(yaw) * c); }
  function freeLength(yaw, e, obstacles) {                                        // hard limit along one direction (0 when the shoulder pivot is almost touching a solid)
    dirFor(yaw, e); desired.copy(pivot).addScaledVector(back, cfg.dist);
    const bc = clearance(pivot, desired, obstacles); return bc >= cfg.dist - 1e-3 ? cfg.dist : Math.max(0, bc - MARGIN);
  }

  function update(player, inp, obstacles, dt) {
    const p = player.position; if (!Number.isFinite(p.x + p.y + p.z)) return;
    dt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    speed = first ? 0 : speed + (Math.hypot(p.x - lastP.x, p.z - lastP.z) / dt - speed) * (1 - Math.exp(-12 * dt)); lastP.copy(p);          // smoothed ground speed (m/s)
    yawVel = first ? 0 : yawVel + ((inp.yaw - lastYaw) / dt - yawVel) * (1 - Math.exp(-20 * dt)); lastYaw = inp.yaw;            // smoothed turn rate (rad/s)
    followY = followY === null || first ? p.y : followY + (p.y - followY) * (1 - Math.exp(-9 * dt));
    const yaw = inp.yaw, e0 = clamp(cfg.elev0 + (inp.pitch - 0.19) * cfg.pitchGain, -0.14, 0.7);
    // shoulder pivot; the side offset shrinks when a wall is right next to the player
    head.set(p.x, followY + cfg.pivot, p.z);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    pivot.set(head.x + rx * cfg.side, head.y, head.z + rz * cfg.side);
    const sc = cfg.side > 0 ? clearance(head, pivot, obstacles) : 0, sideFree = sc >= cfg.side - 1e-3 ? cfg.side : Math.max(0, sc - 0.2);   // clearance returns the free length (= the full length when nothing is hit)
    const wantSide = Math.min(cfg.side, sideFree); side = first ? wantSide : side + (wantSide - side) * (1 - Math.exp(-(wantSide < side ? 30 : 5) * dt));
    side = Math.min(side, sideFree); pivot.set(head.x + rx * side, head.y, head.z + rz * side);
    // squeezed? try a higher elevation before giving up the boom length (pitch of the view only: movement still follows input.yaw)
    const comfort = Math.min(COMFORT, cfg.dist); let liftTarget = 0;
    const a0 = freeLength(yaw, e0, obstacles);
    if (a0 < comfort) {
      let best = 0, bestA = a0;
      for (const L of LIFTS) { if (e0 + L > ELEV_MAX) break; const a = freeLength(yaw, e0 + L, obstacles); if (a > bestA + 0.15) { best = L; bestA = a; } if (a >= comfort) { best = L; break; } }
      liftTarget = best;
    }
    lift = first ? liftTarget : lift + (liftTarget - lift) * (1 - Math.exp(-(liftTarget > lift ? 14 : 2.5) * dt));
    const elev = e0 + lift;
    // boom: fast in, slow out, never longer than the free length (no forced minimum: that put the lens inside the wall)
    dirFor(yaw, elev); desired.copy(pivot).addScaledVector(back, cfg.dist);
    const bc = clearance(pivot, desired, obstacles), available = bc >= cfg.dist - 1e-3 ? cfg.dist : Math.max(0, bc - MARGIN);
    // Early warning (owner request: no near jump): side "whisker" rays fanned around the boom (cfg.whisker m at the camera end, left / right / up) see a
    // wall corner before it crosses the boom itself. Their limit is approached smoothly (cfg.ease per second), so by the time the corner reaches the
    // real boom the camera is already in; the real boom stays a hard limit, so the camera still never enters an obstacle.
    let soft = cfg.dist;
    const wl = cfg.whisker * (1 + clamp(speed / 4.6, 0, 1.4) * RUN_WHISKER);        // the whisker fan opens with speed: a corner is seen earlier when running
    if (cfg.whisker > 0) for (const [ox, oy] of WHISKERS) {
      wtip.copy(desired); wtip.x += rx * ox * wl; wtip.z += rz * ox * wl; wtip.y += oy * cfg.whisker;
      const len = pivot.distanceTo(wtip), wc = clearance(pivot, wtip, obstacles); if (wc < len - 1e-3) soft = Math.min(soft, Math.max(cfg.min, (wc - MARGIN) * cfg.dist / len));
    }
    // yaw lead: while the player turns (mouse flick, Q/R, steering round a corner) the boom swings toward walls that are not behind it yet; two extra rays look where
    // the boom will be in ~0.22 s (and half of that), so a wall in the sweep shortens the boom ahead of time instead of the hard limit catching up in one frame
    const lead = clamp(yawVel * 0.22, -0.6, 0.6);
    if (Math.abs(lead) > 0.04) for (const kf of [1, 0.5]) { const ya = yaw + lead * kf, cy2 = Math.cos(elev); wtip.set(pivot.x + Math.sin(ya) * cy2 * cfg.dist, pivot.y + Math.sin(elev) * cfg.dist, pivot.z + Math.cos(ya) * cy2 * cfg.dist);
      const wc = clearance(pivot, wtip, obstacles); if (wc < cfg.dist - 1e-3) soft = Math.min(soft, Math.max(cfg.min, wc - MARGIN)); }
    const wanted = Math.min(available, soft);
    if (first) distance = wanted;
    else if (available < distance) distance = distance + (available - distance) * (1 - Math.exp(-32 * dt));            // the boom itself is blocked: fast (then clamped below)
    else if (wanted < distance) distance = distance + Math.max((wanted - distance) * (1 - Math.exp(-cfg.ease * dt)), -EASE_MAX_SPEED * dt);   // only a whisker is blocked: ease in (never faster than EASE_MAX_SPEED m/s, so a whisker that suddenly sees a far wall cannot make a big step)
    else distance = distance + (wanted - distance) * (1 - Math.exp(-4 * dt));                                       // free again: slow recovery
    // the hard limit may use the part of the margin that exceeds what the lens needs (SLACK): the camera is then >= 0.34 m from the wall surface (the near plane needs 0.15 m),
    // which takes up to 0.22 m out of the one-frame catch-up when a wall enters the boom at a grazing angle; the eased boom keeps moving toward `available` afterwards
    const hardMax = bc >= cfg.dist - 1e-3 ? cfg.dist : Math.max(0, bc - (MARGIN - SLACK));
    distance = Math.max(0, Math.min(distance, hardMax)); state.soft = soft;
    camera.position.copy(pivot).addScaledVector(back, distance);
    // ground clamp, then verify the clamped position against the same solids (the clamp moves the lens off the tested ray)
    const ck = state.checks; ck.frames++;
    const g = heightAt(camera.position.x, camera.position.z);
    if (Number.isFinite(g) && camera.position.y < g + cfg.ground) { camera.position.y = g + cfg.ground; ck.groundRepairs++; }
    seg.copy(camera.position).sub(pivot); let len = seg.length();
    if (len > 1e-4) { const c = clearance(pivot, camera.position, obstacles); if (c < len - 1e-3) { const keep = Math.max(0, c - 0.02); camera.position.copy(pivot).addScaledVector(seg, keep / len); distance = Math.min(distance, keep); len = keep; ck.pullIns++; } }
    look.copy(pivot); look.y += cfg.lookUp; camera.lookAt(look);                       // aim a little above the shoulder: the player sits just below the centre and the way ahead stays in view
    // near-plane check on the final pose: the four corners of the near plane must be outside every solid and above the ground
    camera.updateMatrixWorld(true);
    const nh = camera.near * Math.tan(camera.fov * Math.PI / 360), nw = nh * camera.aspect; let bad = false;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      corner.set(sx * nw, sy * nh, -camera.near).applyMatrix4(camera.matrixWorld);
      const dl = camera.position.distanceTo(corner), sc2 = solidOnly(camera.position, corner, obstacles, 0);
      const gc = heightAt(corner.x, corner.z); if (sc2 < dl - 1e-4 || (Number.isFinite(gc) && corner.y < gc + 0.02)) bad = true;
    }
    if (bad) { ck.nearViolations++; }
    state.hide = smoothstep01((HIDE_FROM - distance) / (HIDE_FROM - HIDE_TO));      // 0 at 0.9 m and beyond, 1 at 0.35 m and closer: p2a.js scales the character opacity by (1 - 0.9 hide)
    if (liftTarget > 0 || lift > 0.02) ck.lifts++; if (distance < COMFORT) ck.squeezed++;
    Object.assign(state, { distance, side, elev, lift, available }); first = false;
  }
  follow.update = function (player, inp, obstacles, dt) { update(player, inp, obstacles, dt); };
  follow.reset = function () { classic.reset.call(follow); first = true; distance = cfg.dist; side = cfg.side; followY = null; lift = 0; };
  follow.handoff = function () { classic.handoff.call(follow); first = false; if (!Number.isFinite(distance)) distance = cfg.dist; };   // keeps the boom length, side and lift: recovery stays smooth
  state.clear = (a, b, list) => clearance(a, b, list);       // the camera's own free-length test (tools / tests)
  follow.mode = 'chase'; follow.chase = state; follow.classic = classic;

  // pointer-lock mouse look: click (without dragging) to steer the camera with the mouse, Esc releases; the shared drag-to-look keeps working either way
  // (while locked clientX/clientY are frozen, so the shared drag handler adds nothing and the two never double up)
  if (params.get('mouselook') !== '0' && canvas && canvas.requestPointerLock) {
    const allowed = () => { try { return !!input.enabled && !document.hidden && canLook(); } catch (e) { return false; } };
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, type: e.pointerType, button: e.button }; });
    canvas.addEventListener('click', (e) => {
      const d = down; down = null;
      if (!d || d.type !== 'mouse' || d.button !== 0 || e.button !== 0 || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;                      // it was a drag-to-look, not a click
      if (document.pointerLockElement === canvas || !allowed()) return;
      try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* not allowed here */ }
    });
    document.addEventListener('pointerlockchange', () => { state.locked = document.pointerLockElement === canvas; });
    document.addEventListener('pointerlockerror', () => { state.locked = false; });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      if (!allowed()) { try { document.exitPointerLock(); } catch (err) { /* ignore */ } return; }          // dragon mounted, input disabled, tab hidden: give the mouse back
      const mx = clamp(e.movementX || 0, -150, 150), my = clamp(e.movementY || 0, -150, 150);      // a lock can deliver one huge first delta
      input.yaw -= mx * cfg.sens; input.pitch = clamp(input.pitch + my * cfg.sens, -0.2, 0.9);
    });
  }
  return state;
}
