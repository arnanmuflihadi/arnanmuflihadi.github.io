// Merchant Citadel P3-B batch 4: compression relief for the ground-exploration camera (preview-side; the production camera.js is untouched).
// The production follow camera shortens its boom when a wall is behind the player and, while compressed, adds a lift (distance below 2.8 m -> up to +5 m) that ends in a near top-down
// view of the cobbles and the player's head. Passing a boom length a hair below the follow distance switches that lift off (camera.js: `lift = localDistance < followDistance ? 0 : ...`),
// so the camera stays low behind the shoulder and still looks ahead along the street. Engaged with hysteresis (below 2.6 m engage, above 3.6 m release).
export function createCameraRelief(params, followDistance = 11.8) {
  // OFF by default (?relief=1 enables it): measured on the routes it lowers the minimum camera distance from 1.5-1.7 m to 0.5-1.1 m (no lift = the camera really is at the player's shoulder); see the batch 4 docs
  const on = params.get('relief') === '1'; let engaged = false, frames = 0, engagedFrames = 0;
  // CAM-01 (B16 under-balcony snap), OFF by default (?relief-b16=1). The follow camera clamps its boom to the free length the moment the nominal camera ray touches a camera-only box
  // (camera.js: `distance = Math.min(distance, available)`, no smoothing), so a ray that first grazes the B16 balcony rails jumps the boom 13.2 -> 8.1 m in one frame. This zone shortens the boom
  // continuously, before the ray touches the rails: weight = how close the NOMINAL (full-boom) ray passes to the B16 balcony boxes, so it cannot feed back on the shortened boom.
  // Preview-side only: the boxes are read from the live obstacle list (P2A.walkObs), nothing in scene.json, the kit or camera.js changes.
  const b16 = params.get('relief-b16') === '1'; let b16Boxes = null, b16Others = null, b16O = null, b16D = null, b16Weight = 0, b16Frames = 0;
  // ?relief-b16-boom=<m> overrides the boom when fully engaged. Accepted only as a plain decimal inside [B16_BOOM_MIN, followDistance - 0.5]; anything else (NaN, Infinity, negative, empty, hex/exponent,
  // too small = camera at the player's shoulder, too large = no relief at all) falls back to B16_BOOM_DEFAULT with one console warning. 5.5 m is the measured value (docs 13 / 16).
  const B16_BOOM_DEFAULT = 5.5, B16_BOOM_MIN = 3.0, B16_BOOM_MAX = followDistance - 0.5, raw = params.get('relief-b16-boom');
  const rawOk = raw === null || (/^\d+(\.\d+)?$/.test(raw) && Number(raw) >= B16_BOOM_MIN && Number(raw) <= B16_BOOM_MAX);
  const B16_BOOM = raw !== null && rawOk ? Number(raw) : B16_BOOM_DEFAULT, b16BoomRejected = !rawOk;
  if (b16BoomRejected && b16) console.warn(`[camera-relief] ignored relief-b16-boom=${JSON.stringify(raw)} (accepted: decimal ${B16_BOOM_MIN}..${B16_BOOM_MAX} m); using ${B16_BOOM_DEFAULT} m`);
  // CAM-01 tower-wall look-ahead (strafe snap, C1-strafe-east-n68), part of ?relief-b16=1; ?relief-b16-wall=0 switches it off. Strafing sideways into the shadow of a B16 tower wall (x 13-17 / 14-22) puts the
  // whole nominal camera ray behind the wall in ONE frame (clearance 11.7 -> 1.9 m, camera.js then snaps 10.7 -> 1.8 m). While the player moves sideways, the boom is capped by the clearance of the same ray shifted
  // sideways in the direction of travel (the cap rises linearly from that clearance to the full boom over 1.5 s of travel, so the boom changes at ~7 m/s at any speed), which makes the boom shrink continuously before the edge. Once the player's own ray is blocked the
  // production camera is handed back (its compression lift stays as approved). Walls only; the player moving parallel to the wall (primary B16 route) has no lateral speed and is not affected.
  const wallOn = params.get('relief-b16-wall') !== '0', WALL_T = 1.5, WALL_STEP = 0.25, WALL_REACH = 7, WALL_OFFS = [0]; for (let s = WALL_STEP; s <= WALL_REACH + 1e-3; s += WALL_STEP) WALL_OFFS.push(s, -s);
  let wallList = null, wallBox = null, wallCap = 99, wo = null, wd = null, wallPrev = null, wallV = 0;
  const B16_NEAR = 0.3, B16_FAR = 2.0, B16_WALL_LO = 3.0, B16_WALL_HI = 4.5;   // ray-to-box distance for full / zero weight; wall-compression gate
  function boxDist(b, x, y, z) { const dx = Math.max(b.x0 - x, 0, x - b.x1), dy = Math.max(b.y0 - y, 0, y - b.y1), dz = Math.max(b.z0 - z, 0, z - b.z1); return Math.hypot(dx, dy, dz); }
  function b16Local(player) {
    const P = globalThis.P2A; if (!P || !P.walkObs) return followDistance;
    if (!b16Boxes || b16Boxes.src !== P.walkObs) {
      b16Boxes = P.walkObs.filter((o) => o.group === 'balcony' && o.src === 'B16' && !o.oriented).map((o) => ({ x0: o.x - o.w / 2, x1: o.x + o.w / 2, z0: o.z - o.d / 2, z1: o.z + o.d / 2, y0: o.minY ?? -0.2, y1: o.h }));
      b16Boxes.src = P.walkObs;
    }
    if (!b16Boxes.length) return followDistance;
    // nominal camera ray (camera.js: horizontal boom = followDistance along input.yaw, +6.6 m up, +3 m per unit pitch), sampled every 0.5 m
    const yaw = P.input.yaw, ox = player.position.x, oy = player.position.y + 1.25, oz = player.position.z;
    const dx = Math.sin(yaw) * followDistance, dy = 6.6 + P.input.pitch * 3 - 1.25, dz = Math.cos(yaw) * followDistance, n = Math.ceil(Math.hypot(dx, dy, dz) / 0.5);
    let min = 1e9;
    for (let i = 1; i <= n; i++) { const t = i / n; for (const b of b16Boxes) min = Math.min(min, boxDist(b, ox + dx * t, oy + dy * t, oz + dz * t)); }
    const u = Math.min(1, Math.max(0, (min - B16_NEAR) / (B16_FAR - B16_NEAR))), s = u * u * (3 - 2 * u);   // smoothstep: 0 at NEAR, 1 at FAR
    // Stand down where a wall already compresses the nominal ray: a boom below followDistance switches the production camera's compression lift off (camera.js), which at the tower wall
    // (B16 at x 13 and n 66.8) puts the camera at the player's shoulder (0.5 m) instead of the lifted view the production camera gives. Gate on the clearance of the nominal ray against every non-balcony box.
    if (s < 1) {
      if (!b16Others || b16Others.src !== P.camObs) { b16Others = P.camObs.filter((o) => o.group !== 'balcony'); b16Others.src = P.camObs; }
      const V = P.T.Vector3; b16O = b16O || new V(); b16D = b16D || new V(); b16O.set(ox, oy, oz); b16D.set(ox + dx, oy + dy, oz + dz);
      const cl = P.clearDistance(b16O, b16D, b16Others, 0.28, P.heightAt)   /* same call as the follow camera in p2a.js */, v = Math.min(1, Math.max(0, (cl - B16_WALL_LO) / (B16_WALL_HI - B16_WALL_LO)));
      b16Weight = (1 - s) * (v * v * (3 - 2 * v));
    } else b16Weight = 0;
    if (b16Weight > 0) b16Frames++;
    let boom = followDistance + (B16_BOOM - followDistance) * b16Weight;
    if (wallOn) {
      if (!wallList || wallList.src !== P.camObs) {
        wallList = P.camObs.filter((o) => o.src === 'B16' && o.group === 'wall'); wallList.src = P.camObs;
        wallBox = wallList.length ? { x0: Math.min(...wallList.map((o) => o.x - o.w / 2)), x1: Math.max(...wallList.map((o) => o.x + o.w / 2)), z0: Math.min(...wallList.map((o) => o.z - o.d / 2)), z1: Math.max(...wallList.map((o) => o.z + o.d / 2)) } : null;
      }
      const V = P.T.Vector3; wo = wo || new V(); wd = wd || new V(); const px = Math.cos(yaw), pz = -Math.sin(yaw), rayLen = Math.hypot(dx, dy, dz); wallCap = 99;
      // smoothed lateral speed of the player across the view direction (a teleport or a long frame resets it)
      const now = performance.now(), dtv = wallPrev ? (now - wallPrev.t) / 1000 : 0;
      if (wallPrev && dtv > 0 && dtv < 0.1 && Math.hypot(ox - wallPrev.x, oz - wallPrev.z) < 1) { const vl = Math.max(-6, Math.min(6, ((ox - wallPrev.x) * px + (oz - wallPrev.z) * pz) / dtv)); wallV += (vl - wallV) * (1 - Math.exp(-dtv / 0.12)); } else wallV = 0;
      wallPrev = wallPrev || {}; wallPrev.t = now; wallPrev.x = ox; wallPrev.z = oz;
      // only near the towers (the ray and its sideways reach must be able to touch a wall)
      if (wallBox && ox > wallBox.x0 - 16 && ox < wallBox.x1 + 16 && oz > wallBox.z0 - 16 && oz < wallBox.z1 + 16) {
        const reach = Math.min(WALL_REACH, Math.abs(wallV) * WALL_T), dir = Math.sign(wallV);
        for (const s of WALL_OFFS) {
          if (s !== 0 && (s * dir <= 0 || Math.abs(s) > reach)) continue;
          wo.set(ox + px * s, oy, oz + pz * s); wd.set(ox + px * s + dx, oy + dy, oz + pz * s + dz);
          const cl = P.clearDistance(wo, wd, wallList, 0.28, P.heightAt); if (cl >= rayLen - 1e-3) continue;
          if (s !== 0 && cl < 0.05) continue;   // this sideways origin lies inside a solid wall: the player can never stand there
          if (s === 0) { wallCap = 99; break; }   // the player's own ray is blocked: the production camera (clamp + compression lift) is in charge, hand back
          const hc = Math.max(0, (cl - 0.28) / rayLen * followDistance); wallCap = Math.min(wallCap, hc + (followDistance - hc) * Math.abs(s) / reach);
        }
      }
      if (wallCap < boom) boom = wallCap;
    }
    return boom;
  }
  return {
    get engaged() { return engaged; }, get engagedFrames() { return engagedFrames; }, get frames() { return frames; }, get b16Weight() { return b16Weight; }, get b16Frames() { return b16Frames; }, get b16Boom() { return B16_BOOM; }, get b16BoomRejected() { return b16BoomRejected; }, get b16On() { return b16; }, get wallOn() { return wallOn; }, get wallCap() { return wallCap; },
    // (a partial-lift variant was tried and removed: it pushed the camera into the veranda's roof beams)
    localDistance(player, camera) {
      frames++; if (b16) { const l = b16Local(player); return on ? Math.min(l, relief1(player, camera)) : l; }
      return relief1(player, camera);
    },
  };
  function relief1(player, camera) {
      if (!on) return followDistance;
      const d = Math.hypot(camera.position.x - player.position.x, camera.position.y - (player.position.y + 1.25), camera.position.z - player.position.z);
      if (!engaged && d < 2.6) engaged = true; else if (engaged && d > 3.6) engaged = false;
      if (engaged) engagedFrames++;
      return engaged ? followDistance - 0.01 : followDistance;
  }
}
