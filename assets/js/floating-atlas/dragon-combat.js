import * as T from '../vendor/three-atlas.module.js?v=16';
import {createDragonFire, createFireCollision, FIRE_RANGE, flameRadius} from './dragon-fire.js?v=scorch1';

const HEAD = ['spine_3', 'spine_4', 'head', 'mouth_upper', 'mouth_lower'];
const ease = (a, b, r, dt) => a + (b - a) * (1 - Math.exp(-r * dt));
const clamp = T.MathUtils.clamp;
const smooth = t => T.MathUtils.smoothstep(t, 0, 1);

function poseSampler(model, clip) {
  if (!clip) throw Error('Dragon action clip missing');
  return clip.tracks.flatMap(track => {
    const [name, property] = track.name.split('.');
    if (!HEAD.includes(name) || property !== 'quaternion') return [];
    return [{bone: model.getObjectByName(name), curve: track.createInterpolant()}];
  });
}

function createBreathAudio() {
  let context, noise, filter, volume;
  function unlock() {
    if (!globalThis.AudioContext) return;
    if (!context) {
      context = new AudioContext();
      const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
      const data = buffer.getChannelData(0);
      let brown = 0;
      for (let i = 0; i < data.length; i++) {
        const sample = Math.random() * 2 - 1;
        brown = .94 * brown + .06 * sample;
        data[i] = .68 * brown + .32 * sample;
      }
      noise = context.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      volume = context.createGain();
      volume.gain.value = 0;
      noise.connect(filter).connect(volume).connect(context.destination);
      noise.start();
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
  }
  function play(level, frequency) {
    if (!context) return;
    const time = context.currentTime;
    volume.gain.setTargetAtTime(level, time, .055);
    filter.frequency.setTargetAtTime(frequency, time, .06);
  }
  return {unlock, play, dispose() {if (context) {noise.stop(); context.close().catch(() => {});}}};
}

export function createDragonCombat({model, clips, root, world, space, input, canvas, host, wildlife, reduced}) {
  const upper = model.getObjectByName('mouth_upper'), lower = model.getObjectByName('mouth_lower');
  const upperTip = model.getObjectByName('mouth_upper_tip'), lowerTip = model.getObjectByName('mouth_lower_tip');
  const head = model.getObjectByName('head'), neck = model.getObjectByName('spine_4');
  const neckBase = model.getObjectByName('spine_3'), chest = model.getObjectByName('spine_2');
  if (![upper, lower, upperTip, lowerTip, head].every(Boolean)) throw Error('Dragon mouth rig is incomplete');
  const firePose = poseSampler(model, clips.find(clip => clip.name === 'Fire Breath'));
  const bitePose = poseSampler(model, clips.find(clip => clip.name === 'Bite'));
  const socket = new T.Object3D();
  socket.name = 'MouthFireSocket';
  head.add(socket);
  const collision = createFireCollision(world, space), fx = createDragonFire(world.scene, reduced, space);
  const audio = createBreathAudio();
  const origin = new T.Vector3(), direction = new T.Vector3(), desired = new T.Vector3();
  const hinge = new T.Vector3(), jaw = new T.Vector3(), tip = new T.Vector3(), preyCenter = new T.Vector3();
  const reachPoint = new T.Vector3(), reachAxis = new T.Vector3(), contactPoint = new T.Vector3();
  const rotation = head.quaternion.clone(), parentRotation = head.quaternion.clone(), globalRotation = head.quaternion.clone();
  const jawTurn = head.quaternion.clone(), localX = new T.Vector3(1, 0, 0);
  const up = new T.Vector3(0, 1, 0), aimPoint = new T.Vector3();
  const limits = new Float32Array(5).fill(FIRE_RANGE), exposure = new Map(), impact = {kind: ''};
  const groundContact = {position: new T.Vector3(), distance: Infinity};
  const initial = new T.Vector3();
  let state = 'ready', age = 0, phase = 'grounded', actionWeight = 0, button = false, keyboard = false, aiming = false;
  let candidate = null, held = null, nextSense = 0, jawGap = 0, intensity = 0, contactDistance = null;
  let notice = '', noticeUntil = 0, reach = 0, firedAt = 0, captures = 0, consumed = 0, burned = 0, blocked = 0, impactCount = 0, frightened = 0, spentMs = 0;
  let closestBite = Infinity;
  let snapshotClock = 0;
  const abort = new AbortController(), opts = {signal: abort.signal};
  const usable = () => phase === 'mounted' || phase === 'flying';
  const busy = () => ['bite', 'feeding'].includes(state);
  const firing = () => state === 'fire';
  const ready = () => state === 'ready';
  const set = next => {state = next; age = 0;};
  function tell(message) {notice = message; noticeUntil = 2.5;}
  function clear() {
    button = keyboard = aiming = false;
    audio.play(0, 500);
    if (state === 'fire' || state === 'inhale') set('recover');
  }
  function reset() {
    clear();
    if (held) wildlife.release(held);
    held = candidate = null;
    actionWeight = 0;
    exposure.clear();
    set('ready');
  }
  canvas.addEventListener('mousedown', event => {
    if (!usable() || !input.enabled) return;
    if (event.button === 0) {
      button = true;
      audio.unlock();
    } else if (event.button === 2) aiming = true;
  }, opts);
  addEventListener('mouseup', event => {
    if (event.button === 0) button = false;
    if (event.button === 2) aiming = false;
  }, opts);
  canvas.addEventListener('pointercancel', clear, opts);
  canvas.addEventListener('contextmenu', event => {if (usable()) event.preventDefault();}, opts);
  function setKeyboard(value) {keyboard = value; if (value) audio.unlock();}
  function fireRequest() {return button || keyboard;}
  function mouth(syncSocket = true) {
    head.updateWorldMatrix(true, true);
    upperTip.getWorldPosition(tip);
    lowerTip.getWorldPosition(jaw);
    jawGap = jaw.distanceTo(tip);
    origin.lerpVectors(tip, jaw, .5);
    upper.getWorldPosition(hinge);
    lower.getWorldPosition(jaw);
    direction.subVectors(origin, hinge.lerp(jaw, .5)).normalize();
    origin.addScaledVector(direction, .075);
    if (syncSocket) {
      socket.position.copy(head.worldToLocal(tip.copy(origin)));
      socket.lookAt(aimPoint.copy(origin).add(direction));
    }
  }
  function applyPose(samples, time, weight) {
    for (const {bone, curve} of samples) {
      rotation.fromArray(curve.evaluate(time));
      bone.quaternion.slerp(rotation, weight);
    }
  }
  function steerBone(bone, from, to, weight, maxAngle) {
    rotation.setFromUnitVectors(from, to);
    const angle = rotation.angleTo(globalRotation.identity());
    if (angle > maxAngle) rotation.slerp(globalRotation, 1 - maxAngle / angle);
    globalRotation.identity().slerp(rotation, weight);
    bone.parent.getWorldQuaternion(parentRotation);
    bone.quaternion.premultiply(rotation.copy(parentRotation).invert().multiply(globalRotation).multiply(parentRotation));
    mouth(false);
  }
  function center(agent) {return preyCenter.copy(agent.pos).addScaledVector(up, agent.preyHeight * .52);}
  function targetAt(maximum) {
    if (!wildlife) return null;
    let best = null, score = Infinity;
    for (const prey of wildlife.agents) {
      if (!wildlife.eligible(prey)) continue;
      const p = center(prey);
      const dx = p.x - root.position.x, dz = p.z - root.position.z;
      const forward = dx * Math.sin(root.rotation.y) + dz * Math.cos(root.rotation.y);
      const distance = p.distanceTo(origin);
      if (forward < 1.7 || distance > maximum) continue;
      const offAxis = Math.abs(dx * Math.cos(root.rotation.y) - dz * Math.sin(root.rotation.y));
      if (offAxis > .65 + distance * .38 || !collision.visible(origin, p)) continue;
      const cost = distance + offAxis;
      if (cost < score) {score = cost; best = prey;}
    }
    return best;
  }
  function hunt() {
    if (!usable() || !ready() || fireRequest()) return;
    if (phase !== 'mounted') {tell('Land and approach the prey on foot'); return;}
    candidate = targetAt(2.4);
    if (!candidate) {tell('Face an animal and move within reach'); return;}
    contactDistance = null;
    closestBite = Infinity;
    audio.unlock();
    audio.play(.12, 200);
    set('bite');
  }
  function update({dt, control, locomotion}) {
    const begin = performance.now();
    phase = locomotion;
    if (!control || !usable()) clear();
    age += dt;
    noticeUntil -= dt;
    const wantsFire = control && usable() && (button || keyboard);
    if (state === 'ready' && wantsFire) set('inhale');
    if (state === 'inhale' && !wantsFire) set('recover');
    if (state === 'inhale' && age >= .33) {set('fire'); firedAt++; reach = 0;}
    if (state === 'fire' && (!wantsFire || age >= 2.8)) set('recover');
    if (state === 'recover' && age >= .62 && !wantsFire) set('ready');
    if (state === 'recover' && age >= .62 && wantsFire && (button || keyboard)) {
      // Require a fresh press after sustained fire has exhausted the breath.
      tell('Release fire to breathe again');
    }
    const fireMix = state === 'inhale' ? smooth(age / .3) : firing() ? 1 : 0;
    actionWeight = ease(actionWeight, fireMix, 13, dt);
    if (actionWeight > .005 && !busy()) {
      applyPose(firePose, state === 'inhale' ? Math.min(.74, age * 2.2) : .89 + Math.sin(age * 5) * .055, actionWeight);
    }
    if (state === 'bite') applyPose(bitePose, age, smooth(age / .18) * (1 - smooth((age - .84) / .32)));
    if (state === 'feeding') {
      const chew = .445 + Math.sin(age * 20) * .042;
      const swallow = smooth((age - .60) / .46);
      applyPose(bitePose, chew, (1 - smooth((age - .85) / .53)) * .82);
      neck.rotateX(-.13 * Math.sin(Math.min(1, age / 1.1) * Math.PI));
      head.rotateX(-.24 * Math.sin(swallow * Math.PI));
      lower.quaternion.multiply(jawTurn.setFromAxisAngle(localX, Math.sin(age * 20) * .12 * (1 - swallow)));
    }
    mouth();
    if (actionWeight > .01 && !busy()) {
      const steer = root.rotation.y + (aiming ? clamp(Math.atan2(Math.sin(input.yaw), Math.cos(input.yaw)), -.60, .60) : 0);
      const pitch = clamp((phase === 'flying' ? -.20 : .025) - (input.pitch - .12) * .95, -.82, .24);
      desired.set(Math.sin(steer) * Math.cos(pitch), Math.sin(pitch), Math.cos(steer) * Math.cos(pitch));
      steerBone(head, direction, desired, actionWeight * .90, .89);
    } else if (state === 'bite' && candidate && wildlife.eligible(candidate)) {
      const lunge = smooth((age - .22) / .26) * (1 - smooth((age - .68) / .23));
      reachPoint.copy(center(candidate));
      for (let pass = 0; pass < 2; pass++) {
        for (const joint of [head, neck, neckBase, chest]) {
          joint.getWorldPosition(hinge);
          desired.subVectors(reachPoint, hinge).normalize();
          jaw.subVectors(origin, hinge).normalize();
          steerBone(joint, jaw, desired, lunge, joint === chest ? .25 : .42);
        }
      }
    }
    if (state === 'bite' && age >= .47 && age <= .69 && candidate && wildlife.eligible(candidate)) {
      const p = center(candidate);
      upper.getWorldPosition(hinge);
      lower.getWorldPosition(jaw);
      hinge.lerp(jaw, .5);
      reachAxis.subVectors(origin, hinge);
      const along = clamp(contactPoint.subVectors(p, hinge).dot(reachAxis) / reachAxis.lengthSq(), .45, 1);
      contactPoint.copy(hinge).addScaledVector(reachAxis, along);
      const distance = p.distanceTo(contactPoint);
      closestBite = Math.min(closestBite, distance);
      if (distance < candidate.contactRadius && collision.visible(origin, p) && wildlife.capture(candidate)) {
        held = candidate;
        initial.copy(p);
        contactDistance = distance;
        captures++;
        set('feeding');
      }
    }
    if (state === 'bite' && age >= 1.2) {
      tell('The prey moved beyond the bite');
      set('recover');
    }
    mouth();
    if (state === 'feeding') {
      if (held) {
        const swallow = smooth((age - .62) / .39);
        desired.copy(origin).addScaledVector(direction, .18 - swallow * .54).lerp(initial, 1 - smooth(age / .23));
        wildlife.hold(held, desired, root.rotation.y, 1 - .88 * swallow, dt);
        if (age >= 1.01) {
          wildlife.consume(held);
          held = null;
          consumed++;
          tell('Feeding complete');
        }
      }
      if (age >= 1.44) set('recover');
    }
    if (firing()) {
      collision.stream(origin, direction, limits, impact, groundContact);
      reach = Math.min(1, reach + dt * 4.4);
      if (limits[0] < FIRE_RANGE - .16 && intensity < 1) impactCount++;
      intensity = limits[0] < FIRE_RANGE - .16 ? 1 : 0;
    } else intensity = 0;
    nextSense -= dt;
    if (wildlife && control && usable() && nextSense <= 0) {
      nextSense = .14;
      if (ready()) candidate = targetAt(7);
      for (const prey of wildlife.agents) {
        if (!wildlife.alive(prey)) {exposure.delete(prey); continue;}
        const p = center(prey), dx = p.x - origin.x, dy = p.y - origin.y, dz = p.z - origin.z;
        const along = dx * direction.x + dy * direction.y + dz * direction.z;
        const lateral = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
        const targetRadius = Math.min(.65, Math.max(.12, prey.preyHeight * .36));
        if (firing() && along > 0 && along < Math.min(FIRE_RANGE * reach, limits[0] + targetRadius) &&
            lateral < flameRadius(along) + targetRadius) {
          if (collision.visible(origin, p)) {
            const heat = (exposure.get(prey) || 0) + .14 * (1 - along / (FIRE_RANGE * 1.6));
            exposure.set(prey, heat);
            if (heat >= .45 && wildlife.burn(prey)) {
              fx.ignite(prey, true);
              exposure.delete(prey);
              burned++;
              tell('Animal burned');
              continue;
            }
            fx.ignite(prey);
            if (heat >= .085 && wildlife.disturb(prey, root.position, 'fire')) frightened++;
          } else {blocked++; exposure.delete(prey);}
        } else if (exposure.has(prey)) {
          const remaining = exposure.get(prey) - .045;
          if (remaining > 0) exposure.set(prey, remaining);
          else exposure.delete(prey);
        }
        const range = phase === 'flying' ? 11 : 9;
        if (prey.pos.distanceToSquared(root.position) < range * range && collision.visible(origin, p) &&
            wildlife.disturb(prey, root.position, 'dragon')) frightened++;
      }
    }
    fx.update(dt, origin, direction, limits, firing(), groundContact);
    audio.play(!control ? 0 : firing() ? .32 : state === 'inhale' ? .08 : state === 'feeding' && age < 1.03 ? .052 : 0,
      firing() ? 910 + Math.sin(age * 13) * 180 : state === 'feeding' ? 235 + Math.sin(age * 20) * 85 : 330);
    spentMs = ease(spentMs, performance.now() - begin, 4, dt);
    snapshotClock -= dt;
    if (snapshotClock <= 0) {
      snapshotClock = .065;
      Object.assign(host.dataset, {
        dragonAction: state, dragonMouth: origin.toArray().map(v => v.toFixed(2)).join(','),
        dragonAim: direction.toArray().map(v => v.toFixed(3)).join(','), dragonJawGap: jawGap.toFixed(3),
        dragonFireDistance: firing() ? limits[0].toFixed(2) : '', dragonAttackMs: spentMs.toFixed(3),
        dragonFireImpact: firing() ? impact.kind : '',
        dragonBurningAnimals: String(fx.burningAnimals), dragonGroundScorches: String(fx.activeMarks),
        dragonHuntTarget: candidate && wildlife.eligible(candidate) ? candidate.sp : '',
        dragonTargetPosition: candidate && wildlife.eligible(candidate) ? center(candidate).toArray().map(v => v.toFixed(2)).join(',') : '',
        dragonContactDistance: contactDistance === null ? '' : contactDistance.toFixed(3),
        dragonClosestBite: Number.isFinite(closestBite) ? closestBite.toFixed(3) : '',
        dragonCombatTotals: JSON.stringify({firedAt, captures, consumed, burned, frightened, blocked, impactCount}),
        dragonPreyPosition: held ? held.pos.toArray().map(v => v.toFixed(2)).join(',') : '',
      });
    }
  }
  return {update, hunt, setKeyboard, clear, reset, busy, get fighting() {return firing() || state === 'inhale';},
    hint() {
      if (!usable()) return '';
      if (state === 'feeding') return 'Feeding';
      if (state === 'bite') return 'Biting';
      if (firing()) return 'Breathing fire';
      if (noticeUntil > 0) return notice;
      if (phase === 'mounted' && candidate && wildlife.eligible(candidate)) {
        const inRange = center(candidate).distanceTo(origin) <= 2.4;
        return 'Hold LMB / J Fire · ' + (inRange ? 'G Hunt ' : 'Approach ') + candidate.sp.toLowerCase();
      }
      return 'Hold LMB / J Fire';
    },
    fireRequest,
    dispose() {
      if (held) wildlife.release(held);
      abort.abort();
      fx.dispose();
      audio.dispose();
      socket.removeFromParent();
    }
  };
}
