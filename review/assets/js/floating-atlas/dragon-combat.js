import * as T from '../../../../assets/js/vendor/three-atlas.module.js?v=16';
import {createBreathTrail, createDragonFire, createFireCollision, FIRE_RANGE, flameRadius} from './dragon-fire.js?v=scorch1';

import {createJawSweep, HUNT_SPEED} from './dragon-jaw.js';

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

function createBreathAudio(soundLevel = () => 1) {
  let context, noise, filter, volume, master, wingBuffer, growlBuffer;
  const loading = new AbortController();
  let voices = 0;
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
      master = context.createGain();
      master.gain.value = soundLevel();
      master.connect(context.destination);
      noise.connect(filter).connect(volume).connect(master);
      const load = path => fetch(new URL(path, import.meta.url), {signal: loading.signal})
        .then(r => { if (!r.ok) throw Error(r.status); return r.arrayBuffer(); })
        .then(data => context.decodeAudioData(data));
      load('./dragonflap.mp3').then(b => {wingBuffer = b;}).catch(e => {if (!loading.signal.aborted) console.warn(e);});
      load('./growl.flac').then(b => {growlBuffer = b;}).catch(e => {if (!loading.signal.aborted) console.warn(e);});
      noise.start();
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
  }
  function play(level, frequency) {
    if (!context) return;
    const time = context.currentTime;
    master.gain.setTargetAtTime(soundLevel(), time, .06);
    volume.gain.setTargetAtTime(level, time, .055);
    filter.frequency.setTargetAtTime(frequency, time, .06);
  }
  function flap() {
    if (!context || !wingBuffer || !soundLevel()) return;
    const source = context.createBufferSource(), gain = context.createGain(), t = context.currentTime;
    source.buffer = wingBuffer;
    source.playbackRate.value = 1.3;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(.22, t + .055);
    gain.gain.exponentialRampToValueAtTime(.001, t + .59);
    source.connect(gain).connect(master);
    voices++;
    source.onended = () => {voices--;source.disconnect(); gain.disconnect();};
    source.start(t, .24, .80);
  }
  function accent(kind) {
    if (!context || !growlBuffer || !soundLevel()) return;
    const t = context.currentTime, voice = context.createBufferSource(), gain = context.createGain();
    const landing = kind === 'landing';
    voice.buffer = growlBuffer;
    voice.playbackRate.value = landing ? .49 : kind === 'inhale' ? .78 : .92;
    const duration = landing ? .44 : kind === 'inhale' ? .31 : .22;
    gain.gain.setValueAtTime(.001,t);
    gain.gain.exponentialRampToValueAtTime(landing ? .17 : .12,t+.045);
    gain.gain.exponentialRampToValueAtTime(.001,t+duration);
    voice.connect(gain).connect(master);
    voices++;
    voice.onended = () => {voices--;voice.disconnect();gain.disconnect();};
    voice.start(t,.20);voice.stop(t+duration+.015);
  }
  return {unlock, play, flap, accent, inspect: () => ({state:context?.state ?? 'locked',voices,decoded:Number(!!wingBuffer)+Number(!!growlBuffer)}), dispose() {loading.abort(); if (context) {noise.stop(); context.close().catch(() => {});}}};
}

export function createDragonCombat({model, clips, root, world, space, input, canvas, host, wildlife, reduced}) {
  const upper = model.getObjectByName('mouth_upper'), lower = model.getObjectByName('mouth_lower');
  const upperTip = model.getObjectByName('mouth_upper_tip'), lowerTip = model.getObjectByName('mouth_lower_tip');
  const head = model.getObjectByName('head'), neck = model.getObjectByName('spine_4');
  const neckBase = model.getObjectByName('spine_3'), chest = model.getObjectByName('spine_2');
  if (![upper, lower, upperTip, lowerTip, head].every(Boolean)) throw Error('Dragon mouth rig is incomplete');
  const joints = [chest, neckBase, neck, head, upper, lower];
  const clean = joints.map(joint => joint.quaternion.clone());
  let layered = false;
  function restorePose() {
    if (!layered) return;
    joints.forEach((joint, i) => joint.quaternion.copy(clean[i]));
    layered = false;
  }
  const firePose = poseSampler(model, clips.find(clip => clip.name === 'Fire Breath'));
  const bitePose = poseSampler(model, clips.find(clip => clip.name === 'Bite'));
  const authored = Object.fromEntries(['Aerial Grab','Swallow Small','Feed at Ground']
    .map(name => [name, poseSampler(model, clips.find(clip => clip.name === name))]));
  const socket = new T.Object3D();
  socket.name = 'MouthFireSocket';
  head.add(socket);
  const trail = createBreathTrail();
  const collision = createFireCollision(world, space), fx = createDragonFire(world.scene, reduced, space, trail);
  const audio = createBreathAudio(world.soundLevel);
  const origin = new T.Vector3(), direction = new T.Vector3(), desired = new T.Vector3();
  const hinge = new T.Vector3(), jaw = new T.Vector3(), tip = new T.Vector3(), preyCenter = new T.Vector3();
  const jawSweep = createJawSweep();
  const biteUpper = new T.Vector3(), biteLower = new T.Vector3();
  const pastPrey = new T.Vector3(), preyVelocity = new T.Vector3();
  let previousTarget = null, flightSpeed = 0, attempts = 0, misses = 0, bestContact;
  const canContact = (lower, point, target) => lower.y > space.heightAt(lower.x,lower.z) + .015 && collision.visible(point,target);
  const reachPoint = new T.Vector3(), reachAxis = new T.Vector3(), contactPoint = new T.Vector3();
  const rotation = head.quaternion.clone(), parentRotation = head.quaternion.clone(), globalRotation = head.quaternion.clone();
  const beforeSteer = head.quaternion.clone();
  const up = new T.Vector3(0, 1, 0), aimPoint = new T.Vector3();
  const limits = new Float32Array(5).fill(FIRE_RANGE), exposure = new Map(), impact = {kind: ''};
  const groundContact = {position: new T.Vector3(), distance: Infinity};
  const initial = new T.Vector3(), pastMouth = new T.Vector3(), pastAim = new T.Vector3(), offset = new T.Vector3();
  const pastLimits = new Float32Array(5);
  let state = 'ready', age = 0, phase = 'grounded', actionWeight = 0, button = false, keyboard = false, aiming = false;
  let candidate = null, held = null, nextSense = 0, jawGap = 0, intensity = 0, contactDistance = null;
  let notice = '', noticeUntil = 0, reach = 0, firedAt = 0, captures = 0, consumed = 0, burned = 0, blocked = 0, impactCount = 0, frightened = 0, spentMs = 0;
  let closestBite = Infinity, feedingTime = 1, sensedTime = 0, aerialCaptures = 0;
  let lastWingClip;
  let airborneBite = false, meal = '', lastWingTime = 0, meals = 0;
  if (wildlife) wildlife.dragonPosition = root.position;
  const nearby=()=>wildlife.agentsNear?.(root.position)??wildlife.agents;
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
    restorePose();
    set('ready');
  }
  let canvasPointer;
  canvas.addEventListener('pointerdown', event => {canvasPointer = event.pointerType;}, opts);
  canvas.addEventListener('mousedown', event => {
    if (canvasPointer === 'touch' || !usable() || !input.enabled) return;
    if (event.button === 0) {
      button = true;
      audio.unlock();
    } else if (event.button === 2) aiming = true;
  }, opts);
  addEventListener('mouseup', event => {
    if (event.button === 0) button = false;
    if (event.button === 2) aiming = false;
  }, opts);
  canvas.addEventListener('pointercancel', event => {if (event.pointerType !== 'touch') clear();}, opts);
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
    const before = beforeSteer.copy(bone.quaternion);
    bone.quaternion.premultiply(rotation.copy(parentRotation).invert().multiply(globalRotation).multiply(parentRotation));
    mouth(false);
    lowerTip.getWorldPosition(jaw);
    if (jaw.y < space.heightAt(jaw.x, jaw.z) + .055) {
      bone.quaternion.copy(before);
      mouth(false);
    }
  }
  function center(agent) {return preyCenter.copy(agent.pos).addScaledVector(up, agent.preyHeight * (agent.state === 'DEAD' || (agent.state === 'CAPTURED' && agent.capturedDead) ? .26 : .52));}
  function reachablePrey(prey) {
    // A carcass remains a grounded feeding opportunity. A swoop intercepts living prey.
    return wildlife.eligible(prey) && (phase !== 'flying' || wildlife.alive(prey));
  }
  function targetAt(maximum) {
    if (!wildlife) return null;
    let best = null, score = Infinity;
    for (const prey of nearby()) {
      if (!reachablePrey(prey)) continue;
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
  function hunt(lowPass = false) {
    if (!usable() || !ready() || fireRequest()) return;
    airborneBite = phase === 'flying';
    if (airborneBite && !lowPass) {tell('Enter a low hunting glide'); return;}
    candidate = targetAt(airborneBite ? 4.6 + Math.min(HUNT_SPEED,flightSpeed) * .39 : 2.4);
    if (!candidate) {tell('Face an animal and move within reach'); return;}
    jawSweep.clear();
    previousTarget = null;
    bestContact = null;
    attempts++;
    contactDistance = null;
    closestBite = Infinity;
    audio.unlock();
    audio.play(.12, 200);
    set('bite');
  }
  function update({dt, control, locomotion, lowPass, speed, clip, clipTime}) {
    const begin = performance.now();
    if (phase === 'landing' && locomotion === 'mounted') audio.accent('landing');
    phase = locomotion;
    flightSpeed = Math.max(speed,0);
    if (control && (clip === 'Fly Flap' || clip === 'Fly Hover') && clip === lastWingClip && clipTime < lastWingTime) audio.flap();
    lastWingClip=clip;
    lastWingTime = clipTime;
    if (!control || !usable()) {
      if (busy()) reset();
      else clear();
    }
    if (airborneBite && state === 'bite' && (!lowPass || speed > HUNT_SPEED + .65)) { misses++; set('recover'); }
    joints.forEach((joint, i) => clean[i].copy(joint.quaternion));
    layered = true;
    age += dt;
    noticeUntil -= dt;
    const wantsFire = control && usable() && (button || keyboard);
    if (state === 'ready' && wantsFire) {set('inhale');audio.accent('inhale');}
    if (state === 'inhale' && age > .9) { set('recover'); tell('Breathe again when the jaw is clear'); }
    if (state === 'inhale' && !wantsFire) set('recover');
    if (state === 'inhale' && age >= .33 && jawGap >= .34) {set('fire'); firedAt++; reach = 0;}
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
    if (state === 'bite') applyPose(airborneBite ? authored['Aerial Grab'] : bitePose, age, smooth(age / .18) * (1 - smooth((age - .84) / .32)));
    if (state === 'feeding') {
      const progress = age / feedingTime;
      const clip = meal === 'carcass' ? 'Feed at Ground' : 'Swallow Small';
      const duration = meal === 'carcass' ? 2.45 : 1.06;
      applyPose(authored[clip], Math.min(1, progress) * duration,
        smooth(age / .11) * (1 - smooth((progress - .88) / .22)));
    }
    mouth();
    if (actionWeight > .01 && !busy()) {
      const steer = root.rotation.y + (aiming ? clamp(Math.atan2(Math.sin(input.yaw), Math.cos(input.yaw)), -.60, .60) : 0);
      const pitch = clamp((phase === 'flying' ? -.20 : .025) - (input.pitch - .12) * .95, -.82, .24);
      desired.set(Math.sin(steer) * Math.cos(pitch), Math.sin(pitch), Math.cos(steer) * Math.cos(pitch));
      steerBone(head, direction, desired, actionWeight * .90, .89);
    } else if ((state === 'bite' && candidate && reachablePrey(candidate)) || (state === 'feeding' && held && meal === 'carcass')) {
      const lunge = state === 'feeding' ? .88 : smooth((age - .22) / .26) * (1 - smooth((age - .68) / .23));
      reachPoint.copy(center(candidate));
      if (airborneBite && state === 'bite') {
        if (previousTarget === candidate) {
          preyVelocity.subVectors(reachPoint, pastPrey).multiplyScalar(1 / dt).clampLength(0, 6);
        } else preyVelocity.set(0,0,0);
        pastPrey.copy(reachPoint);
        previousTarget = candidate;
        reachPoint.addScaledVector(preyVelocity,.075);
      }
      for (let pass = 0; pass < 2; pass++) {
        for (const joint of [head, neck, neckBase, chest]) {
          joint.getWorldPosition(hinge);
          desired.subVectors(reachPoint, hinge).normalize();
          jaw.subVectors(origin, hinge).normalize();
          steerBone(joint, jaw, desired, lunge, joint === chest ? .25 : .42);
        }
      }
    }
    if (state === 'bite' && (airborneBite || (age >= .47 && age <= .69)) && candidate && reachablePrey(candidate)) {
      const p = center(candidate);
      upper.getWorldPosition(hinge);
      lower.getWorldPosition(jaw);
      hinge.lerp(jaw, .5);
      reachAxis.subVectors(origin, hinge);
      const along = clamp(contactPoint.subVectors(p, hinge).dot(reachAxis) / reachAxis.lengthSq(), .45, 1);
      contactPoint.copy(hinge).addScaledVector(reachAxis, along);
      let distance = p.distanceTo(contactPoint), contact;
      lowerTip.getWorldPosition(biteLower);
      if (airborneBite) {
        upperTip.getWorldPosition(biteUpper);
        const sweep = jawSweep.sample({agent:candidate,age,hinge,upper:biteUpper,lower:biteLower,prey:p,canContact});
        closestBite = Math.min(closestBite,sweep.separation);
        if (sweep.measured && (!bestContact || sweep.measured.ellipse < bestContact.ellipse)) bestContact=sweep.measured;
        contact = sweep.hit;
        if (contact) distance = contact.distance;
      } else {
        closestBite = Math.min(closestBite,distance);
        if (distance < candidate.contactRadius && canContact(biteLower,origin,p)) contact = {age,gap:jawGap,swept:false};
      }
      const capability = wildlife.capability(candidate), priorState = candidate.state;
      if (contact && wildlife.capture(candidate)) {
        host.dataset.dragonLastCapture = JSON.stringify({species:candidate.sp, priorState, airborne:airborneBite,
          distance, heading:root.rotation.y, speed, position:root.position.toArray(), ...contact});
        held = candidate;
        initial.copy(p);
        contactDistance = distance;
        captures++;
        if (airborneBite) aerialCaptures++;
        meal = capability;
        feedingTime = meal === 'carcass' ? 2.45 : meal === 'medium' ? 1.85 : 1.06;
        audio.accent('bite');
        set('feeding');
      }
    }
    if (state === 'bite' && age >= 1.2) {
      misses++;
      tell('The prey moved beyond the bite');
      set('recover');
    }
    mouth();
    if (state === 'feeding') {
      if (held) {
        const progress = age / feedingTime;
        const swallow = smooth((progress - .52) / .45);
        // Carry the full-size prey until it passes behind the jaw hinge.
        upper.getWorldPosition(hinge);
        const depth = origin.distanceTo(hinge) + held.preyWidth * .65;
        desired.copy(origin).addScaledVector(direction, .08 - swallow * depth).lerp(initial, 1 - smooth(age / .19));
        if (meal !== 'carcass') wildlife.hold(held, desired, root.rotation.y, 1, dt);
        if (progress >= 1) {
          if (meal === 'carcass') {
            if (wildlife.finishGroundMeal(held)) meals++;
          } else if (wildlife.consume(held)) consumed++;
          held = null;
          tell('Feeding complete');
        }
      }
      if (age >= feedingTime + .38) set('recover');
    }
    if (firing()) {
      collision.stream(origin, direction, limits, impact, groundContact);
      reach = Math.min(1, reach + dt * 4.4);
      if (limits[0] < FIRE_RANGE - .16 && intensity < 1) impactCount++;
      intensity = limits[0] < FIRE_RANGE - .16 ? 1 : 0;
    } else intensity = 0;
    trail.record(dt, origin, direction, limits, firing());
    nextSense -= dt;
    sensedTime += dt;
    if (wildlife && control && usable() && nextSense <= 0) {
      nextSense += .10;
      const coolingSeconds = sensedTime;
      sensedTime = 0;
      if (ready()) candidate = targetAt(7);
      for (const prey of nearby()) {
        if (prey.heatGeneration !== prey.generation) { exposure.delete(prey); prey.heatGeneration = prey.generation; }
        if (!wildlife.alive(prey)) {exposure.delete(prey); continue;}
        const p = center(prey);
        const targetRadius = clamp(prey.preyHeight * .36, .12, .65);
        const ageDistance = p.distanceTo(origin);
        let along = 0, exposed = false;
        if (ageDistance < FIRE_RANGE + 7 && trail.sample(Math.min(ageDistance, FIRE_RANGE), pastMouth, pastAim, pastLimits)) {
          along = offset.subVectors(p, pastMouth).dot(pastAim);
          if (along >= 0 && along < FIRE_RANGE && trail.sample(along, pastMouth, pastAim, pastLimits)) {
            along = offset.subVectors(p, pastMouth).dot(pastAim);
            const side = offset.x * pastAim.z - offset.z * pastAim.x;
            const limit = Math.min(pastLimits[0], pastLimits[side >= 0 ? 1 : 2], pastLimits[offset.y > along * pastAim.y ? 3 : 4]);
            exposed = along > 0 && along < limit + targetRadius && offset.addScaledVector(pastAim, -along).length() < flameRadius(along) + targetRadius;
          }
        }
        if (exposed) {
          if (collision.visible(pastMouth, p)) {
            const heat = (exposure.get(prey) || 0) + Math.min(.2, coolingSeconds) * (1 - along / (FIRE_RANGE * 1.6));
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
          const remaining = exposure.get(prey) - .32 * coolingSeconds;
          if (remaining > 0) exposure.set(prey, remaining);
          else exposure.delete(prey);
        }
        const range = phase === 'flying' ? 11 : 9;
        if (prey.pos.distanceToSquared(root.position) < range * range && collision.visible(origin, p) &&
            wildlife.disturb(prey, root.position, 'dragon')) frightened++;
      }
    }
    const particleStart = performance.now();
    fx.update(dt, origin, direction, limits, firing(), groundContact);
    const particleMs = performance.now() - particleStart;
    audio.play(!control ? 0 : firing() ? .32 : state === 'inhale' ? .08 : state === 'feeding' && age < 1.03 ? .052 : 0,
      firing() ? 910 + Math.sin(age * 13) * 180 : state === 'feeding' ? 235 + Math.sin(age * 20) * 85 : 330);
    spentMs = ease(spentMs, performance.now() - begin, 4, dt);
    snapshotClock -= dt;
    if (snapshotClock <= 0) {
      snapshotClock = .065;
      Object.assign(host.dataset, {
        dragonActionClip: state === 'feeding' ? (meal === 'carcass' ? 'Feed at Ground' : 'Swallow Small') :
          state === 'bite' ? (airborneBite ? 'Aerial Grab' : 'Bite') : (actionWeight > .05 ? 'Fire Breath' : clip || ''),
        dragonAudio: JSON.stringify(audio.inspect()),
        dragonAction: state, dragonParticleMs: particleMs.toFixed(3), dragonMouth: origin.toArray().map(v => v.toFixed(2)).join(','),
        dragonAim: direction.toArray().map(v => v.toFixed(3)).join(','), dragonJawGap: jawGap.toFixed(3),
        dragonFireDistance: firing() ? limits[0].toFixed(2) : '', dragonAttackMs: spentMs.toFixed(3),
        dragonFireImpact: firing() ? impact.kind : '',
        dragonBurningAnimals: String(fx.burningAnimals), dragonGroundScorches: String(fx.activeMarks),
        dragonHuntTarget: candidate && reachablePrey(candidate) ? candidate.sp : '',
        dragonTargetPosition: candidate && reachablePrey(candidate) ? center(candidate).toArray().map(v => v.toFixed(2)).join(',') : '',
        dragonContactDistance: contactDistance === null ? '' : contactDistance.toFixed(3),
        dragonJawFit: bestContact ? JSON.stringify(bestContact) : '',
        dragonClosestBite: Number.isFinite(closestBite) ? closestBite.toFixed(3) : '',
        dragonCombatTotals: JSON.stringify({firedAt, attempts, misses, captures, aerialCaptures, consumed, meals, burned, frightened, blocked, impactCount}),
        dragonPreyPosition: held ? held.pos.toArray().map(v => v.toFixed(2)).join(',') : '',
      });
    }
  }
  return {update, unlock: audio.unlock, restorePose, canHunt: () => ready() && !fireRequest(), hunt, setKeyboard, clear, reset, busy, biting: () => state === 'bite', get fighting() {return firing() || state === 'inhale';},
    // brief: state only (touch, and the Horizon HUD, which shows the keys as keycaps).
    hint(brief = input.touchMode) {
      if (!usable()) return '';
      if (state === 'feeding') return 'Feeding';
      if (state === 'bite') return 'Biting';
      if (firing()) return 'Breathing fire';
      if (noticeUntil > 0) return notice;
      if (candidate && reachablePrey(candidate)) {
        const inRange = center(candidate).distanceTo(origin) <= (phase === 'flying' ? 4.6 + Math.min(HUNT_SPEED,flightSpeed) * .39 : 2.4);
        const action = inRange ? wildlife.capability(candidate) === 'carcass' ? 'Feed on ' : 'Hunt ' : 'Approach ';
        return (brief ? '' : 'Hold LMB / J Fire · ' + (inRange ? 'G ' : '')) + action + candidate.sp.toLowerCase();
      }
      if (brief) return '';
      return phase === 'flying' ? 'Hold J Fire · G Hunting glide / bite' : 'Hold LMB / J Fire';
    },
    fireRequest,
    dispose() {
      restorePose();
      if (wildlife) wildlife.dragonPosition=undefined;
      if (held) wildlife.release(held);
      abort.abort();
      fx.dispose();
      audio.dispose();
      socket.removeFromParent();
    }
  };
}
