const HOVER_TIMING = 1.26;
const WING_AMPLITUDE = [.88, .86, .80, .73, .60];

/** Shape a preview-only copy of the authored wingbeat around each joint's average pose. */
export function shapeHover(source, quaternion) {
  const clip = source.clone();
  const center = quaternion.clone(), pose = quaternion.clone(), reference = quaternion.clone();
  clip.duration *= HOVER_TIMING;
  for (const track of clip.tracks) {
    track.scale(HOVER_TIMING);
    const wing = /^wing_([1-5])_[lr]\.quaternion$/.exec(track.name);
    const amount = wing ? WING_AMPLITUDE[Number(wing[1]) - 1] :
      /^shoulder_[lr]\.quaternion$/.test(track.name) ? .94 :
      /^wing_feather_.+_[lr]\.quaternion$/.test(track.name) ? .72 : 1;
    if (amount === 1 || track.times.length < 3) continue;
    const values = track.values;
    reference.fromArray(values);
    let x = 0, y = 0, z = 0, w = 0;
    // Average within one quaternion hemisphere. The last key repeats the first.
    for (let i = 0; i < values.length - 4; i += 4) {
      pose.fromArray(values,i);
      const sign = pose.dot(reference) < 0 ? -1 : 1;
      x += sign * pose.x; y += sign * pose.y; z += sign * pose.z; w += sign * pose.w;
    }
    center.set(x,y,z,w).normalize();
    for (let i = 0; i < values.length; i += 4) {
      pose.fromArray(values,i);
      pose.slerp(center,1-amount).toArray(values,i);
    }
  }
  return clip;
}

export function hoverFlightClip(current, speed, climbRate) {
  // Use actual vertical motion and separate entry/exit thresholds so a small
  // change in input does not keep restarting the wingbeat at a fixed pose.
  const hovering = current === 'Fly Hover';
  return speed > (hovering ? 2.6 : 1.7) || climbRate > (hovering ? 1.35 : .75) ? 'Fly Flap' : 'Fly Hover';
}

export function sharedWingbeatPhase(current, next) {
  return current === 'Fly Hover' && next === 'Fly Flap' || current === 'Fly Flap' && next === 'Fly Hover';
}
