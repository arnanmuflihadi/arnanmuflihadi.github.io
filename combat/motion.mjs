import {gripProfiles} from './grips/profiles.mjs';

// Review-only animation and equipment layer. The host still owns movement.
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const ease = x => { const t = clamp(x); return t * t * (3 - 2 * t); };
const lowerBody = /^(thigh|calf|foot|ball|pelvis|root)/;
const holdTime = 1.15;

export function combatClips(native, donor) {
 const clips = new Map();
 for (const source of [...native, ...donor]) {
  const tracks = source.tracks.filter(track => track.name.endsWith('.quaternion') || track.name === 'pelvis.position');
  clips.set(source.name, new source.constructor(source.name, source.duration, tracks.map(track => {
   if (track.name !== 'pelvis.position') return track;
   const inPlace = track.clone();
   for (let i = 0; i < inPlace.values.length; i += 3) {
    inPlace.values[i] = inPlace.values[0];
    inPlace.values[i + 2] = inPlace.values[2];
   }
   return inPlace;
  })));
 }
 // Keep the native weapon stance while the retargeted legs supply directional steps.
 function layer(name, legs, torso) {
  if (!clips.has(legs)) return;
  const gait = clips.get(legs);
  const upper = clips.get(torso).tracks.filter(track => !lowerBody.test(track.name)).map(track => {
   const held = track.clone();
   held.times = new Float32Array([0]);
   held.values = held.values.slice(0, 4);
   return held;
  });
  clips.set(name, new gait.constructor(name, gait.duration,
   [...gait.tracks.filter(track => lowerBody.test(track.name)), ...upper]));
 }
 for (const direction of ['Forward', 'Backward', 'StrafeLeft', 'StrafeRight'])
  layer('Guard' + direction, 'KI_' + direction, 'Sword_Idle');
 layer('StaffCarry', 'Walk_Loop', 'Idle_Loop');
 return clips;
}

function createEquipment(T, model, outfit) {
 const v = (...xyz) => new T.Vector3(...xyz);
 const right = model.getObjectByName('hand_r');
 const left = model.getObjectByName('hand_l');
 const pelvis = model.getObjectByName('pelvis');
 const staff = outfit === 'ARC';
 const data = structuredClone(gripProfiles);
 const handEquipment = data.equipment[staff ? 'atlas.wanderer.staff' : 'atlas.vanguard.sword'];
 const shieldProfile = data.equipment['atlas.vanguard.shield'];
 const carry = data.poses[handEquipment.carry];
 const shieldPose = data.poses[shieldProfile.carry];
 const q = model.quaternion.clone();
 function geometryGroup(name, names, pivot) {
  const group = new T.Group();
  group.name = name;
  group.position.fromArray(pivot);
  const parts = model.getObjectsByProperty('isMesh', true).filter(part => names.test(part.name));
  model.add(group);
  model.updateWorldMatrix(true, true);
  parts.forEach(part => group.attach(part));
  return group;
 }
 function socket(name, hand, pose) {
  const object = new T.Object3D();
  object.name = name;
  hand.add(object);
  object.position.fromArray(pose.position);
  object.quaternion.fromArray(pose.rotation);
  return object;
 }
 const gear = geometryGroup(staff ? 'StaffEquipment' : 'SwordEquipment',
  staff ? /^ARC_(staff|crown)/ : /^VAN_sword/, handEquipment.sourcePivot);
 const grip = socket(staff ? 'StaffGrip' : 'SwordGrip', right, carry);
 const sheath = new T.Object3D();
 sheath.name = 'HipScabbardGrip';
 sheath.position.set(-.296, 1.083, .02);
 sheath.quaternion.setFromUnitVectors(v(0, 1, 0), v(-.10, -.91, -.40).normalize());
 model.add(sheath);
 model.updateWorldMatrix(true, true);
 pelvis.attach(sheath);
 const storage = new T.Group();
 sheath.add(storage);
 const shield = !staff && socket('ShieldGrip', left, shieldPose);
 const handles = new T.Group();
 if (shield) {
  const liner = model.getObjectByName('VAN_sword_handle_1').material;
  const brass = model.getObjectByName('VAN_sword_crossguard').material;
  for (const [width, length, depth, y, mat] of [
   [.124, .795, .062, .49, liner], [.135, .065, .068, .12, brass], [.085, .07, .067, .854, brass],
  ]) {
   const mesh = new T.Mesh(new T.BoxGeometry(width, length, depth), mat);
   mesh.position.y = y;
   storage.add(mesh);
  }
  const face = geometryGroup('ShieldEquipment', /^VAN_shield/, shieldProfile.sourcePivot);
  shield.add(face, handles);
  face.position.fromArray(shieldProfile.plateOffset);
  const {radius, length, returnDepth} = shieldProfile.handle;
  const bar = new T.Mesh(new T.CylinderGeometry(radius, radius, length, 12), liner);
  bar.name = 'ShieldContactBar';
  handles.add(bar);
  for (const side of [-1, 1]) {
   const mount = new T.Mesh(new T.CylinderGeometry(radius, radius, returnDepth, 10), brass);
   mount.rotation.x = Math.PI/2;
   mount.position.set(0, side*(length/2-radius), returnDepth/2);
   handles.add(mount);
  }
 }
 const upper = model.getObjectByName('upperarm_r'), lower = model.getObjectByName('lowerarm_r');
 const wristOffset = v(), inverseGrip = q.clone();
 const aimFrom = v(), aimTo = v(), pivot = v(), parentRotation = q.clone(), world = q.clone();
 const goalRotation = q.clone(), target = v(), shoulder = v(), elbow = v(), bend = v(), axis = v();
 const targetGrip = v(), end = v();
 const arm = [upper, lower, right].map(bone => ({ bone, base: bone.quaternion.clone() }));
 const leftBase = left.quaternion.clone();
 const modelRotation = q.clone(), modelScale = v();
 const fingers = [...Object.keys(carry.joints), ...(shield ? Object.keys(shieldPose.joints) : [])]
  .map(name => {
   const bone = model.getObjectByName(name);
   return {name,bone,base:bone.quaternion.clone(),side:name.at(-1)};
  });
 const authored = Object.fromEntries(Object.entries(data.poses).map(([id,pose]) =>
  [id, Object.fromEntries(Object.entries(pose.joints).map(([name,value]) => [name,q.clone().fromArray(value)]))]));
 const mixedPose = q.clone(), openPose = q.clone();
 const rightWrist = q.clone().fromArray(handEquipment.wristCorrection?.manualRotation ?? [0,0,0,1]);
 const leftWrist = q.clone().fromArray(shieldProfile.wristCorrection.manualRotation ?? [0,0,0,1]);
 function steerWrist(hand, attachment, sourceAxis, direction, weight, maxAngle) {
  aimFrom.copy(sourceAxis).applyQuaternion(attachment.getWorldQuaternion(world));
  aimTo.copy(direction).applyQuaternion(model.getWorldQuaternion(modelRotation));
  goalRotation.setFromUnitVectors(aimFrom, aimTo).multiply(hand.getWorldQuaternion(world));
  goalRotation.premultiply(hand.parent.getWorldQuaternion(parentRotation).invert());
  hand.quaternion.rotateTowards(goalRotation, Math.min(maxAngle, hand.quaternion.angleTo(goalRotation)*weight));
  hand.updateWorldMatrix(false, true);
 }
 function aim(joint, jointEnd, point) {
  joint.getWorldPosition(pivot);
  aimFrom.copy(jointEnd).sub(pivot).normalize();
  aimTo.copy(point).sub(pivot).normalize();
  q.setFromUnitVectors(aimFrom, aimTo).multiply(joint.getWorldQuaternion(world));
  q.premultiply(joint.parent.getWorldQuaternion(parentRotation).invert());
  joint.quaternion.copy(q);
  joint.updateWorldMatrix(false, true);
 }

 function reach(weight, gripPosition, gripRotation) {
  if (weight <= 0) return;
  const handWorld = goalRotation.copy(gripRotation).multiply(inverseGrip.copy(grip.quaternion).invert());
  model.getWorldScale(modelScale);
  target.copy(wristOffset.copy(grip.position)).multiplyScalar(modelScale.x).applyQuaternion(handWorld).negate().add(gripPosition);
  upper.getWorldPosition(shoulder);
  lower.getWorldPosition(elbow);
  const lengthA = shoulder.distanceTo(elbow);
  const lengthB = elbow.distanceTo(right.getWorldPosition(end));
  axis.copy(target).sub(shoulder);
  const distance = clamp(axis.length(), .035, lengthA + lengthB - .002);
  axis.normalize();
  // Keep the elbow outside the cuirass, and keep the bend direction stable across reversal.
  bend.set(-1, -.38, -.1).applyQuaternion(model.getWorldQuaternion(modelRotation));
  bend.addScaledVector(axis, -bend.dot(axis)).normalize();
  const along = (lengthA ** 2 - lengthB ** 2 + distance ** 2) / (2 * distance);
  elbow.copy(shoulder).addScaledVector(axis, along)
   .addScaledVector(bend, Math.sqrt(Math.max(0, lengthA * lengthA - along * along)));
  aim(upper, lower.getWorldPosition(end), elbow);
  aim(lower, right.getWorldPosition(end), target);
  right.quaternion.copy(right.parent.getWorldQuaternion(parentRotation).invert().multiply(handWorld));
  for (const { bone, base } of arm) bone.quaternion.slerp(base, 1 - weight);
  upper.updateWorldMatrix(false, true);
 }

 const pull = new T.Object3D();
 sheath.add(pull);
 const carryRotation = q.clone(), up = v(0, 1, 0), out = v(0,0,1);
 const staffAngle = v(...(handEquipment.wristCorrection?.carryAxis ?? [0,1,0])).normalize();
 const guardYaw = shieldProfile.wristCorrection.guardYawRadians;
 const guardFace = v(Math.sin(guardYaw),0,Math.cos(guardYaw));
 const restorePose = [...arm, ...fingers, {bone:left, base:leftBase}];
 let handoff = 0, guardWeight = 0, staffWeight = .8, castWeight = 0;
 function placeGear(socket) {
  if (gear.parent !== socket) socket.add(gear);
  gear.position.set(0, 0, 0);
  gear.quaternion.identity();
 }
 return {
  restore() {
   for (const {bone,base} of restorePose) bone.quaternion.copy(base);
  },
  apply({ state, time, mounted, dt = 0, dodgeStowed = false }) {
   for (const {bone,base} of restorePose) base.copy(bone.quaternion);
   gear.visible = !mounted;
   storage.visible = !staff && !mounted;
   if (shield) shield.visible = !mounted;
   if (mounted) return;
   model.updateWorldMatrix(true, true);
   let close = 1, releasing = 0;
   if (staff) {
    const activeCast = ['prepare', 'ready', 'charge', 'release', 'cast-recover'].includes(state);
    const wristWeight = state === 'release' || state === 'dodge' ? .18 : activeCast ? .63 : .78;
    const blend = 1 - Math.exp(-17 * dt);
    staffWeight += (wristWeight - staffWeight) * blend;
    castWeight += (Number(activeCast) - castWeight) * blend;
    steerWrist(right, grip, up, staffAngle, staffWeight, 1.05);
    placeGear(grip);
   } else {
    guardWeight += (Number(state === 'guard') - guardWeight) * (1 - Math.exp(-16 * dt));
    if (guardWeight > .001) steerWrist(left, shield, out, guardFace, guardWeight, .42);
    const transfer = state === 'draw' || state === 'stow';
    if (transfer) {
     const fraction = clamp(time / holdTime);
     const phase = state === 'draw' ? fraction : 1 - fraction;
     const reachWeight = ease(phase / .24) * (1 - ease((phase - .67) / .31));
     // The sword switches sockets only at contact. After the pull clears the
     // scabbard, the arm can blend back to the clip with the sword still in hand.
     pull.position.y = -.76 * ease((phase - .24) / .43);
     pull.getWorldPosition(targetGrip);
     pull.getWorldQuaternion(carryRotation);
     reach(reachWeight, targetGrip, carryRotation);
     if (phase >= .24 && phase <= .67) handoff = grip.getWorldPosition(end).distanceTo(targetGrip);
     placeGear(phase >= .24 ? grip : sheath);
     close = ease((phase - .14) / .10);
     releasing = ease(phase/.14);
    } else {
     const drawn = state !== 'relaxed' && !dodgeStowed;
     placeGear(drawn ? grip : sheath);
     close = Number(drawn);
    }
   }
   if (staff || !['draw','stow'].includes(state)) right.quaternion.multiply(rightWrist);
   if (shield) left.quaternion.multiply(leftWrist);
   for (const {name,side,bone,base} of fingers) {
    if (side === 'l') {
     bone.quaternion.slerpQuaternions(base, authored[shieldProfile.carry][name], shieldProfile.blendWeight);
    } else if (staff) {
     mixedPose.slerpQuaternions(authored[handEquipment.carry][name], authored[handEquipment.cast][name], castWeight);
     bone.quaternion.slerpQuaternions(base, mixedPose, handEquipment.blendWeight);
    } else {
     openPose.slerpQuaternions(authored['hand.relaxed.r'][name], authored['hand.release.r'][name], releasing);
     mixedPose.slerpQuaternions(openPose, authored[handEquipment.carry][name], close);
     bone.quaternion.slerpQuaternions(base, mixedPose, handEquipment.blendWeight);
    }
   }
  },
  reset() { guardWeight = castWeight = handoff = 0; staffWeight = .8; },
  calibration(id) {
   const editingShield=id.endsWith('.shield');
   const definition=editingShield ? shieldProfile : handEquipment;
   const handle=editingShield ? shield : grip;
   const wrist=editingShield ? leftWrist : rightWrist;
   const poseIds=editingShield ? [definition.carry] : staff ?
    [definition.carry,definition.cast] : [definition.carry,'hand.relaxed.r','hand.release.r'];
   return {
    definition, poses:poseIds, handle,
    get(id) {
     return {id, position:handle.position.toArray(), rotation:handle.quaternion.toArray(),
      joints:Object.fromEntries(Object.entries(authored[id]).map(([key,rotation])=>[key,rotation.toArray()]))};
    },
    set(draft) {
     handle.position.fromArray(draft.position);
     handle.quaternion.fromArray(draft.rotation);
     for(const [key,value] of Object.entries(draft.joints))authored[draft.id][key].fromArray(value);
    },
    setWrist(rotation) { wrist.fromArray(rotation).normalize(); },
    showHandle(on) {
     const objects=editingShield?handles.children :
      gear.getObjectsByProperty('isMesh',true).filter(o=>staff?/ARC_staff(?:_\d+)?$/.test(o.name):/^VAN_sword_handle/.test(o.name));
     objects.forEach(obj=>{obj.visible=on;});
    },
   };
  },
  get handoff() { return handoff; },
  dispose() {
   storage.traverse(part => { if (part.isMesh) part.geometry.dispose(); });
   handles.traverse(part => { if (part.isMesh) part.geometry.dispose(); });
  },
 };
}

export function createCombatMotion(T, model, clips, outfit, variant = 'native') {
 const staff = outfit === 'ARC';
 const baseline = variant === 'baseline';
 const donor = variant === 'alternative';
 const mixer = new T.AnimationMixer(model);
 const equipment = baseline ? null : createEquipment(T, model, outfit);
 let state = 'relaxed', time = 0, action, mounted = false, pending = null, charging = false;
 let buffered = false;
 const oneShot = {
  attack: 'Sword_Regular_A_Rec', combo: 'Sword_Regular_Combo', heavy: 'Sword_Heavy_Combo',
  dodge: 'Roll', prepare: 'Spell_Simple_Enter', release: 'Spell_Simple_Shoot', 'cast-recover': 'Spell_Simple_Exit',
 };
 function enter(next) { state = next; time = 0; }
 function command(next, down = true) {
  if (mounted) return;
  if (baseline) {
   if (down && ['attack', 'heavy', 'combo'].includes(next)) enter(staff ? 'release' : 'attack');
   return;
  }
  if (next === 'attack' && staff) {
   charging = down;
   if (!down && state === 'charge' && time >= .28) enter('release');
   if (!down) return;
  }
  if (!down) return;
  if (next === 'equip') {
   if (state === 'relaxed') enter(staff ? 'prepare' : 'draw');
   else if (state === 'ready' || state === 'guard') enter(staff ? 'cast-recover' : 'stow');
   return;
  }
  if (next === 'dodge' && !['draw', 'stow', 'dodge'].includes(state)) {
   pending = state === 'relaxed' ? 'relaxed' : 'ready';
   enter('dodge');
  } else if (state === 'ready' || state === 'guard') {
   if (next === 'attack') enter(staff ? 'charge' : 'attack');
   if (!staff && (next === 'heavy' || next === 'combo')) enter(next);
  } else if (!staff && state === 'attack' && next === 'attack' && time >= .18) {
   buffered = true;
  }
 }

 function poseFor(motion) {
  const jump = { takeoff: 'Jump_Start', airborne: 'Jump_Loop', landing: 'Jump_Land' }[motion.phase];
  if (jump) return jump;
  if (state === 'guard') return 'Idle_Shield_Loop';
  if (state === 'charge') return 'Spell_Simple_Idle_Loop';
  if (state === 'attack') return baseline ? 'Sword_Regular_A' : donor ? 'KI_Melee' : oneShot.attack;
  if (oneShot[state]) return oneShot[state];
  if (state === 'draw') return time < .4 ? 'Idle_Loop' : 'Sword_Idle';
  if (state === 'stow') return time < .63 ? 'Sword_Idle' : 'Idle_Loop';
  if (state === 'ready') {
   if (motion.speed > .17) {
    if (staff) return 'StaffCarry';
    const name = (donor ? 'KI_' : 'Guard') + (motion.direction ?? 'Forward');
    return clips.has(name) ? name : 'Walk_Loop';
   }
   return staff ? 'Spell_Simple_Idle_Loop' : donor ? 'KI_GuardIdle' : 'Sword_Idle';
  }
  return motion.speed > 3.2 ? 'Jog_Fwd_Loop' : motion.speed > .17 ? (staff && !baseline ? 'StaffCarry' : 'Walk_Loop') : 'Idle_Loop';
 }

 function step(dt, motion = {}) {
  if (mounted) return;
  const was = state;
  time += dt;
  if (state === 'draw' && time >= holdTime) enter('ready');
  else if (state === 'stow' && time >= holdTime) enter('relaxed');
  else if (state === 'charge' && ((!charging && time >= .28) || time >= 1.25)) enter('release');
  else if (state === 'ready' && !staff && motion.guard) enter('guard');
  else if (state === 'guard' && !motion.guard) enter('ready');
  else if (oneShot[state] && action?.getClip().name === poseFor(motion) && action.time >= action.getClip().duration - .001) {
   const after = state === 'dodge' ? pending : state === 'release' && !baseline ? 'cast-recover'
    : state === 'cast-recover' || baseline ? 'relaxed' : buffered ? 'combo' : 'ready';
   buffered = false;
   enter(after);
  }
  const name = poseFor(motion);
  const clip = clips.get(name);
  if (!clip) throw Error('Missing motion: ' + name);
  const next = mixer.clipAction(clip);
  const once = Boolean(oneShot[state]) || name === 'Jump_Start' || name === 'Jump_Land';
  if (next !== action || (once && was !== state)) {
   if (action && next !== action) action.fadeOut(.13);
   next.reset().setEffectiveWeight(1).setLoop(once ? T.LoopOnce : T.LoopRepeat, once ? 1 : Infinity);
   next.clampWhenFinished = once;
   next.fadeIn(action === next ? 0 : .13).play();
   action = next;
  }
  const rate = name === 'Sword_Heavy_Combo' ? 1.16 : name === 'Roll' ? 1.42
   : /^(Guard.+|KI_(Forward|Backward|StrafeLeft|StrafeRight)|StaffCarry)$/.test(name)
    ? clamp((motion.speed ?? 2.1) / (name === 'StaffCarry' ? 2.1 : 2.6), .48, 1.75)
    : name === 'Jump_Start' ? 3.9 : name === 'Jump_Land' ? 4.5 : 1;
  action.setEffectiveTimeScale(rate);
  equipment?.restore();
  mixer.update(dt);
  equipment?.apply({state, time, mounted, dt, dodgeStowed: state === 'dodge' && pending === 'relaxed'});
 }
 return {
  mixer, command, step,
  calibration: id => equipment?.calibration(id),
  get state() { return state; },
  get clip() { return action?.getClip().name ?? ''; },
  get elapsed() { return time; },
  get handoff() { return equipment?.handoff ?? 0; },
  get facingLocked() { return !baseline && !['relaxed', 'dodge'].includes(state); },
  reset() {
   equipment?.restore();
   mixer.stopAllAction(); action = null;
   pending = null; buffered = charging = false;
   enter('relaxed');
   equipment?.reset();
   if (!mounted) step(0);
  },
  mounted(on) {
   mounted = on;
   if (on) {
    equipment?.restore();
    mixer.stopAllAction();
    equipment?.apply({state, time, mounted});
   } else this.reset();
  },
  dispose() { mixer.stopAllAction(); mixer.uncacheRoot(model); equipment?.dispose(); },
 };
}
