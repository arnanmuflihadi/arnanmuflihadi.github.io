// Jaw markers and prey bounds are sampled after posing. Sweep them together so
// prey crossing the mouth between updates is tested in relative motion.
import {Vector3} from '../../../../assets/js/vendor/three-atlas.module.js?v=16';

export const HUNT_SPEED = 7.5;
const OPEN = .13;
// The exported upper jaw spans 0.332 m at 1.42× in its bind pose
// (376 vertices predominantly weighted to mouth_upper). Use its inner half-width.
const HALF_WIDTH = .16;

export function createJawSweep() {
  const makeFrame = () => ({
    hinge:new Vector3(), upper:new Vector3(), lower:new Vector3(), prey:new Vector3(), age:0,
  });
  const previous = makeFrame(), current = makeFrame(), sample = makeFrame();
  const midpoint = new Vector3(), axis = new Vector3(), aperture = new Vector3();
  const side = new Vector3(), offset = new Vector3(), closest = new Vector3();
  let history = false, target;
  return {
    clear() { history = false; target = null; },
    sample({agent, age, hinge, upper, lower, prey, canContact}) {
      current.hinge.copy(hinge); current.upper.copy(upper); current.lower.copy(lower);
      current.prey.copy(prey); current.age = age;
      const consecutive = history && target === agent && age > previous.age && age - previous.age <= .051;
      const dx = consecutive ? Math.max(previous.upper.distanceTo(upper),previous.lower.distanceTo(lower),
        previous.hinge.distanceTo(hinge)) + previous.prey.distanceTo(prey) : 0;
      const steps = Math.max(1, Math.ceil(dx / .035));
      const preyHalfHeight = agent.preyHeight * .45;
      const preyHalfWidth = agent.preyWidth * .5;
      const preyHalfDepth = (agent.preyLength ?? agent.preyWidth) * .5;
      const c = Math.cos(agent.yaw || 0), s = Math.sin(agent.yaw || 0);
      const extent = axis => Math.hypot((axis.x*c-axis.z*s)*preyHalfWidth,axis.y*preyHalfHeight,
        (axis.x*s+axis.z*c)*preyHalfDepth);
      let hit = null, separation = Infinity, error = Infinity, measured;
      for (let i = 1; i <= steps; i++) {
        const alpha = i / steps;
        const start = consecutive ? previous : current;
        const time = start.age + (age - start.age) * alpha;
        if (time < .44 || time > .76) continue;
        sample.upper.lerpVectors(start.upper,upper,alpha);
        sample.lower.lerpVectors(start.lower,lower,alpha);
        sample.hinge.lerpVectors(start.hinge,hinge,alpha);
        sample.prey.lerpVectors(start.prey,prey,alpha);
        aperture.subVectors(sample.upper,sample.lower);
        const gap = aperture.length();
        if (gap < OPEN) continue;
        aperture.divideScalar(gap);
        midpoint.copy(sample.upper).lerp(sample.lower,.5);
        axis.subVectors(midpoint,sample.hinge);
        const length = axis.length();
        if (length < .001) continue;
        axis.divideScalar(length);
        side.crossVectors(axis,aperture).normalize();
        aperture.crossVectors(side,axis).normalize();
        offset.subVectors(sample.prey,sample.hinge);
        const ahead = offset.dot(axis);
        const along = Math.max(.47, Math.min(1, ahead / length));
        closest.copy(sample.hinge).addScaledVector(axis,length*along);
        const distance = sample.prey.distanceTo(closest);
        separation = Math.min(separation,distance);
        // Distances outside the physical aperture must fit the prey's
        // ellipsoid. The mouth tapers toward the hinge and at the tip.
        const longitudinal = (ahead - along*length) / extent(axis);
        const vertical = Math.max(0,Math.abs(offset.dot(aperture)) - gap * .5 * along) / extent(aperture);
        const lateral = Math.max(0,Math.abs(offset.dot(side)) - HALF_WIDTH) / extent(side);
        const ellipse = longitudinal**2 + vertical**2 + lateral**2;
        if (ellipse < error) {error=ellipse; measured={ellipse, distance, gap, longitudinal, vertical, lateral, bottom:sample.lower.y, preyY:sample.prey.y};}
        if (ellipse > 1) continue;
        if (!canContact(sample.lower, closest, sample.prey)) continue;
        hit = {distance, age:time, swept:consecutive && i < steps, gap};
        break;
      }
      previous.hinge.copy(hinge); previous.upper.copy(upper); previous.lower.copy(lower);
      previous.prey.copy(prey); previous.age = age;
      history = true;
      target = agent;
      return {hit, separation, measured};
    }
  };
}
