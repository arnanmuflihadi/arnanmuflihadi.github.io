import {shapeHover,hoverFlightClip,sharedWingbeatPhase} from './dragon-hover.js';
import {HUNT_SPEED} from './dragon-jaw.js';
import * as T from '../../../../assets/js/vendor/three-atlas.module.js?v=16';
import {createFlightSpace, createTestPlatform} from './dragon-flight-space.js';
import {createRiderPose, createSaddle, mountProgress, prepareDragonSkin} from './dragon-rig.js';
import {disposeAsset} from '../../../../assets/js/urban-atlas/rigged-actor.js?v=22';

export function dragonFlightEnabled(url = globalThis.location?.href) {
  if (!url) return false;
  const value = new URL(url);
  return ['localhost', '127.0.0.1', '[::1]'].includes(value.hostname) &&
    value.searchParams.get('dragon-flight') === 'free';
}

const assetUrl = new URL('../../../../validation/dragon-r22/jade-dragon.glb', import.meta.url);
const SCALE = 1.42;
const TAKEOFF_CLEARANCE = 5.2;
const MOUNT_TIME = 1.28;
const DISMOUNT_TIME = 1.02;
const UP = new T.Vector3(0, 1, 0);
const clamp = T.MathUtils.clamp;
const smooth = t => T.MathUtils.smoothstep(t, 0, 1);
const ease = (value, target, rate, dt) => value + (target - value) * (1 - Math.exp(-rate * dt));

function selectSpawn(space, spawn) {
  for (const radius of [10, 14, 18, 24, 30]) {
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12;
      const spot = space.landingAt(spawn.x + Math.cos(a) * radius, spawn.z + Math.sin(a) * radius);
      if (spot) return spot;
    }
  }
  throw Error('No safe dragon clearing near the explorer spawn');
}

function createDragonActions(model, clips, groundTravel) {
  const mixer = new T.AnimationMixer(model);
  const names = ['Idle', 'Take Off', 'Fly Flap', 'Fly Glide', 'Fly Hover', 'Land'];
  if (groundTravel) names.push('Walk');
  const actions = new Map(names.map(name => {
    const clip = clips.find(c => c.name === name);
    if (!clip || !clip.tracks.length) throw Error('Dragon clip missing: ' + name);
    return [name, mixer.clipAction(name === 'Fly Hover' ? shapeHover(clip,model.quaternion) : clip)];
  }));
  let current;
  function play(name, transition = .22) {
    const next = actions.get(name);
    if (next === current) return;
    const once = name === 'Take Off' || name === 'Land';
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).setLoop(once ? T.LoopOnce : T.LoopRepeat, once ? 1 : Infinity);
    if (current && sharedWingbeatPhase(current.getClip().name,name)) {
      const progress=current.time/current.getClip().duration;
      next.time=progress*next.getClip().duration;
      transition=.32;
    }
    next.clampWhenFinished = once;
    next.play();
    if (current) current.crossFadeTo(next, transition, false);
    current = next;
  }
  play('Idle');
  return {play, duration: name => actions.get(name).getClip().duration,
    update(dt, pace = 1) { current.setEffectiveTimeScale(pace); mixer.update(dt); },
    get time() { return current.time; }, get name() { return current.getClip().name; },
    dispose() {mixer.stopAllAction(); mixer.uncacheRoot(model);}};
}

export async function createDragonFlight({world, town, host, camera, input, follow, actor, spawn, reduced, canControl, clearance,
  combatFactory, wildlife}) {
  const asset = await new T.GLTFLoader().loadAsync(assetUrl.href);
  const space = createFlightSpace(world,town);
  const home = world.restoredHome?.(space) ?? selectSpawn(space,spawn);
  let previewSpawn = spawn;
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8;
    const x = home.x + Math.cos(angle) * 6.25, z = home.z + Math.sin(angle) * 6.25;
    if (space.safe(x, z) && Math.abs(space.heightAt(x, z) - home.y) < .3 &&
        !space.groundBlocked(x, z, world.obstacles)) {previewSpawn = {x, z}; break;}
  }
  const initialYaw = Math.atan2(previewSpawn.x - home.x, previewSpawn.z - home.z);
  const root = new T.Group(), body = new T.Group(), model = asset.scene;
  root.name = 'Free-flight dragon';
  root.add(body);
  body.add(model);
  model.scale.setScalar(SCALE);
  model.position.y = .025;
  const animation = createDragonActions(model, asset.animations, combatFactory);
  animation.update(0);
  const contacts = [], skeletons = new Set();
  model.traverse(o => {
    if (!o.isSkinnedMesh) return;
    o.frustumCulled = false;
    o.castShadow = true;
    skeletons.add(o.skeleton);
    contacts.push(prepareDragonSkin(o));
  });
  if (!contacts.length) throw Error('The dragon GLB has no skinned mesh');
  const spine = model.getObjectByName('spine_1');
  const saddle = createSaddle(body);
  const shadow = new T.Mesh(new T.PlaneGeometry(3.8, 4.6), new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: {opacity: {value: 0}},
    vertexShader: 'varying vec2 vUV; void main() { vUV = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec2 vUV; uniform float opacity; void main() { float r = length((vUV - .5) * 2.); gl_FragColor = vec4(.04, .05, .035, opacity * (1. - smoothstep(.15, 1., r))); }',
  }));
  shadow.rotation.x = -Math.PI / 2;
  root.add(shadow);
  const platform = world.flightTestPlatform === false ? null : createTestPlatform(world.scene);
  root.position.copy(home);
  world.scene.add(root);
  world.registry?.identity('jade-dragon',root);
  const combat = combatFactory?.({model, clips: asset.animations, root, world, space, input, host, wildlife, reduced,
    canvas: host.querySelector('canvas')});
  let lowPass = false, glideAge = 0;
  let phase = 'grounded', elapsed = 0, yaw = Math.atan2(home.x - spawn.x, home.z - spawn.z);
  let speed = 0, verticalSpeed = 0, turnRate = 0, target = null, landingStart = 0, abortHeight = 0;
  let notice = '', lastNotice = '', validity = 'unassessed', nextSiteCheck = 0;
  let footOffset = 0, contactGap = null, riderError = 0, mixerMs = 0, poseMs = 0;
  let actionLean = 0, cameraDistance = 0, surfaceGrade = 0, zoom = 1;
  const takeoffTime = animation.duration('Take Off'), landingTime = animation.duration('Land');
  let riderPose, from, mountSide, dismount, cameraYaw = yaw, lastGround = home.clone(), lastYaw = yaw;
  const approachingVelocity = new T.Vector3();
  let abortFloor, groundPin, arrivalPin;
  const floorAt=(x,z)=>space.floorAt(x,z,root.position.y);
  const cameraPosition = new T.Vector3(), cameraFocus = new T.Vector3();
  const facing = root.quaternion.clone(), tilt = root.quaternion.clone(), sidePoint = new T.Vector3();
  const mountPath = new T.Vector3(), launchTop = new T.Vector3();
  const next = new T.Vector3(), focus = new T.Vector3(), desired = new T.Vector3(), localSeat = new T.Vector3();
  const riderPosition = new T.Vector3(), seatWorld = new T.Vector3(), seatPoint = new T.Vector3();
  const keys = new Set(), listeners = new AbortController();
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.className = 'dragon-status';
  host.append(status);

  const active = () => phase !== 'grounded';
  const onGround = () => ['grounded', 'mounting', 'mounted', 'dismounting'].includes(phase) ||
    (phase === 'takeoff' && elapsed < .42) || (phase === 'landing' && elapsed >= .73 * landingTime);
  const actionButton = host.querySelector('[data-combat-action="jump"]');
  const landmarkButton = host.querySelector('[data-landmark-interact]');
  function setActionButton() {
    if (landmarkButton) landmarkButton.hidden = active() && phase !== 'mounted';
    if (actionButton) {
      actionButton.hidden = active() && phase !== 'mounted';
      actionButton.querySelector('span').textContent = active() ? 'Take off' : 'Jump';
    }
  }
  function setPhase(value, message = '') {
    if (value !== 'flying') { lowPass = false; glideAge = 0; }
    phase = value;
    if(world.registry){
      if (['grounded','mounting','mounted','dismounting','takeoff'].includes(value)) {
        groundPin?.();
        groundPin=world.pinAt(root.position,value);
        const safe=value==='grounded' ? actor()?.root.position : space.dismountAt(root.position,yaw);
        if(safe)world.onSettled?.(safe);
      } else { groundPin?.();groundPin=null; }
      if(!['approach','landing','goAround'].includes(value)){arrivalPin?.();arrivalPin=null;}
    }
    elapsed = 0;
    notice = message;
    host.dataset.dragonState = value;
    setActionButton();
  }
  function report(player) {
    const distance = player ? root.position.distanceTo(player) : Infinity;
    const labels = {
      grounded: canMount(player) ? 'E Mount dragon' : `Dragon clearing · ${Math.round(distance)} m`,
      mounting: 'Mounting dragon',
      mounted: combat?.busy() ? 'Mounted' :
        [combat && 'W/S Walk · A/D Turn', !combat?.fighting && 'Space Take off · E Dismount'].filter(Boolean).join(' · '),
      takeoff: 'Taking off',
      goAround: 'Climbing to regain clearance',
      flying: lowPass ? 'Hunting glide · W/S speed · Shift boost · A/D steer · C descend · G bite · Space climb out' : 'In flight · W Accelerate · S Brake · A/D Turn · Space Climb · C Descend · Shift Boost · F Land',
      approach: 'Landing approach · F Cancel',
      landing: onGround() ? 'Ground contact · Wings settling' : 'Landing · F Cancel',
      dismounting: 'Dismounting',
    };
    // Horizon HUD: the compass carries the dragon's distance and the keycap row carries the keys, so the status keeps the state only.
    const horizon = host.dataset.ui === 'horizon', brief = input.touchMode || horizon;
    const touchLabels = {
      grounded: canMount(player) ? 'Dragon ready to mount' : horizon && !input.touchMode ? '' : labels.grounded,
      mounted: 'Mounted',
      flying: lowPass ? 'Hunting glide' : 'In flight',
      approach: 'Landing approach',
      landing: onGround() ? labels.landing : 'Landing',
    };
    const hint = combat?.hint(brief);
    const message = [notice, brief ? touchLabels[phase] ?? labels[phase] : labels[phase], hint].filter(Boolean).join(horizon ? '. ' : ' · ');
    if (message !== lastNotice) {status.textContent = message; lastNotice = message;}
  }
  function fitGround(dt) {
    const grounded = onGround();
    const x = root.position.x, z = root.position.z, dx = Math.sin(yaw), dz = Math.cos(yaw);
    if (grounded) {
      const along = floorAt(x + dx * .74, z + dz * .74) - floorAt(x - dx * .74, z - dz * .74);
      const across = floorAt(x + dz * .51, z - dx * .51) - floorAt(x - dz * .51, z + dx * .51);
      surfaceGrade = Math.hypot(along / 1.48, across / 1.02);
      body.rotation.x = ease(body.rotation.x, -clamp(Math.atan2(along, 1.48), -.15, .15), 9, dt);
      body.rotation.z = ease(body.rotation.z, clamp(Math.atan2(across, 1.02), -.15, .15), 9, dt);
    }
    if (grounded || phase === 'landing') {
      root.updateMatrixWorld(true);
      let low = Infinity, high = -Infinity;
      for (const measure of contacts) {
        const [min, max] = measure(floorAt, model.position.y);
        low = Math.min(low, min);
        high = Math.max(high, max);
      }
      const correction = clamp(.009 - low, -.16, .23);
      footOffset = grounded ? Math.max(correction, ease(footOffset, correction, 14, dt)) :
        ease(footOffset, Math.max(.025, correction), 14, dt);
      contactGap = [low + footOffset, high + footOffset];
    } else {
      footOffset = ease(footOffset, .025, 8, dt);
      contactGap = null;
    }
    model.position.y = footOffset;
    const floor = floorAt(x,z);
    const lift = root.position.y - floor;
    shadow.visible = lift < 1.2 && (grounded || phase === 'landing' || phase === 'takeoff');
    if (Number.isFinite(floor))shadow.position.y = floor - root.position.y + .028;
    shadow.material.uniforms.opacity.value = .31 * (1 - smooth(lift / 1.2));
  }
  function pilotOnSaddle(dt) {
    root.updateMatrixWorld(true);
    if (spine) body.worldToLocal(spine.getWorldPosition(seatPoint));
    else seatPoint.set(0, 1, .3);
    seatPoint.x = 0;
    seatPoint.y += .49;
    seatPoint.z -= .79;
    if (!localSeat.lengthSq()) localSeat.copy(seatPoint);
    localSeat.lerp(seatPoint, 1 - Math.exp(-18 * dt));
    saddle.root.position.copy(localSeat);
    const rider = actor();
    if (!rider || !active() || !riderPose) { riderError = 0; return; }
    let blend = 1;
    body.getWorldQuaternion(facing);
    const brace = combat?.busy() ? (lowPass ? .14 : .075) : combat?.fighting ? .065 : phase === 'landing' ? -.045 : 0;
    actionLean = ease(actionLean, brace, 6, dt);
    tilt.setFromAxisAngle(sidePoint.set(1, 0, 0), .09 + clamp(speed * .004, 0, .09) + clamp(verticalSpeed * .010, -.06, .07) + actionLean);
    rider.root.quaternion.copy(facing.multiply(tilt));
    if (phase === 'mounting') {
      const progress = mountProgress(elapsed, MOUNT_TIME);
      blend = progress.pose;
      rider.root.quaternion.slerpQuaternions(riderPose.facing, rider.root.quaternion, progress.travel);
    } else if (phase === 'dismounting') {
      blend = 1 - smooth(elapsed / DISMOUNT_TIME);
      tilt.setFromAxisAngle(UP, yaw);
      rider.root.quaternion.slerp(tilt, 1 - blend);
    }
    seatWorld.copy(localSeat);
    body.localToWorld(seatWorld);
    riderPosition.copy(riderPose.pelvis).applyQuaternion(rider.root.quaternion).negate().add(seatWorld);
    if (phase === 'mounting') {
      const {t, travel} = mountProgress(elapsed, MOUNT_TIME);
      const step = smooth(t / .36);
      mountPath.lerpVectors(from, mountSide, step);
      mountPath.y=floorAt(mountPath.x,mountPath.z);
      riderPosition.lerpVectors(mountPath, riderPosition, travel);
      riderPosition.y += Math.sin(t * Math.PI) * .21;
    } else if (phase === 'dismounting') {
      const t = clamp(elapsed / DISMOUNT_TIME, 0, 1);
      riderPosition.lerp(dismount, smooth(t));
      riderPosition.y += Math.sin(t * Math.PI) * .25;
    }
    rider.root.position.copy(riderPosition);
    riderError = riderPose.apply(blend);
  }
  function restoreExplorer(point, facing) {
    const explorer = actor();
    if (explorer) {
      riderPose?.restore();
      explorer.root.position.copy(point);
      explorer.root.rotation.set(0, facing, 0);
      explorer.reset();
    }
    riderPose = null; zoom = 1;
    input.yaw = facing + Math.PI;
    input.pitch = .12;
    input.clear();
    keys.clear();
    combat?.clear();
    follow.handoff();
  }
  function cancel() {
    if (!active()) return;
    combat?.reset();
    root.position.copy(lastGround);
    yaw = lastYaw;
    body.rotation.set(0, 0, 0);
    speed = verticalSpeed = turnRate = 0;
    target = null;
    validity = 'unassessed';
    animation.play('Idle');
    restoreExplorer(space.dismountAt(lastGround, yaw) || lastGround, yaw);
    setPhase('grounded');
  }
  function canMount(player) {
    return player && !active() && actor()?.movement.grounded && Math.abs(player.y - root.position.y) < .8 &&
      player.distanceTo(root.position) < 4.7;
  }
  function start() {
    const explorer = actor();
    if (!canControl() || !canMount(explorer?.root.position)) return false;
    from = explorer.root.position.clone();
    const side = (from.x - root.position.x) * Math.cos(yaw) - (from.z - root.position.z) * Math.sin(yaw);
    mountSide = new T.Vector3(root.position.x + Math.cos(yaw) * Math.sign(side || 1) * 1.48,
      root.position.y, root.position.z - Math.sin(yaw) * Math.sign(side || 1) * 1.48);
    if (!space.riderPathClear(from, mountSide) || !space.riderPathClear(mountSide, root.position)) {
      notice = 'Approach the saddle from the side';
      return false;
    }
    combat?.unlock();
    explorer.stop();
    explorer.reset();
    riderPose = createRiderPose(explorer, saddle);
    lastGround.copy(root.position);
    lastYaw = yaw;
    input.clear();
    input.yaw = 0;
    input.pitch = .12;
    cameraYaw = yaw;
    cameraPosition.copy(camera.position);
    cameraFocus.copy(from);
    cameraFocus.y += 1.3;
    setPhase('mounting');
    return true;
  }
  function tryDismount() {
    if (phase !== 'mounted' || !canControl() || combat?.busy() || combat?.fighting) return;
    dismount = space.dismountAt(root.position, yaw);
    if (dismount) setPhase('dismounting');
    else notice = 'No room to dismount here';
  }
  function takeoff() {
    if (combat?.busy() || combat?.fighting || combat?.fireRequest()) return;
    const liftOrigin = space.landingAt(root.position.x, root.position.z,undefined,root.position.y+.65);
    launchTop.copy(root.position).y += TAKEOFF_CLEARANCE;
    if (!liftOrigin || !space.airClear(launchTop)) {
      notice = 'The wings need more clearance';
      return;
    }
    lastGround.copy(root.position);
    lastYaw = yaw;
    validity = 'unassessed';
    animation.play('Take Off', .16);
    setPhase('takeoff');
  }
  function occupied(site) {
    return (wildlife?.agentsNear?.(site) ?? wildlife?.agents)?.some(a => a.group === 'ground' && a.state !== 'RESPAWN_PENDING' && a.state !== 'CAPTURED' &&
      Math.abs(a.pos.y - site.y) < 3 && Math.hypot(a.pos.x - site.x, a.pos.z - site.z) < 6.1 + (a.preyWidth || .5) / 2);
  }
  function findLanding() {
    const drift = clamp(speed * .25, 0, 5);
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const offsets = [[0, drift], [0, 0]];
    for (const radius of [2, 4, 7, 10, 14]) {
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4;
        offsets.push([Math.sin(angle) * radius, Math.cos(angle) * radius]);
      }
    }
    const reports = [];
    for (const [u, v] of offsets) {
      const report = {};
      const site = space.landingAt(root.position.x + dx * v + dz * u, root.position.z + dz * v - dx * u, report,root.position.y-3);
      reports.push(report);
      if (!site) continue;
      if (occupied(site)) {report.reason = 'occupied by wildlife'; continue;}
      if (root.position.y - site.y < 3 || root.position.y - site.y > 75) {report.reason = 'approach altitude'; continue;}
      if (!space.dismountAt(site, yaw)) {report.reason = 'no supported dismount'; continue;}
      next.copy(site);
      next.y = Math.max(root.position.y, site.y + TAKEOFF_CLEARANCE);
      if (space.routeClear(root.position, next) && space.routeClear(next, launchTop.set(site.x, site.y + TAKEOFF_CLEARANCE, site.z))) {
        report.reason = 'selected';
        host.dataset.dragonLandingSurvey = JSON.stringify(reports);
        return site;
      }
      report.reason = 'approach blocked';
    }
    host.dataset.dragonLandingSurvey = JSON.stringify(reports);
    return null;
  }
  function goAround(message) {
    world.landingEvent?.({requestId, phase:'go-around', reason:message, at:root.position.toArray()});
    abortFloor = target?.y ?? lastGround.y;
    abortHeight = Math.max(root.position.y + .5, abortFloor + TAKEOFF_CLEARANCE);
    validity = 'rejected';
    target = null;
    animation.play('Fly Hover', .23);
    setPhase('goAround', message);
  }
  let requestId = 0, lastLandingFault, approachLevel, approachAligned;
  function requestLanding() {
    if (combat?.busy() || combat?.fighting || combat?.fireRequest()) {
      notice = 'Release fire and finish feeding before landing';
      return;
    }
    if (phase === 'landing') { if (!onGround()) goAround('Landing cancelled'); return; }
    if (phase === 'approach') {
      target = null;
      validity = 'unassessed';
      world.landingEvent?.({requestId, phase:'cancelled', at:root.position.toArray()});
      setPhase('flying', 'Landing cancelled');
      return;
    }
    requestId++;
    target = findLanding();
    if (!target) {
      world.landingEvent?.({requestId, phase:'rejected', candidates:JSON.parse(host.dataset.dragonLandingSurvey || '[]')});
      validity = 'rejected';
      notice = 'No safe landing nearby. Fly toward an open clearing';
      return;
    }
    const region = world.registry.regions.get(target.regionId);
    target.generation = region.detail;
    world.landingEvent?.({requestId, phase:'selected', region:target.regionId, surface:target.surfaceId,
      at:target.toArray(), generation:world.generationOf?.(region), candidates:JSON.parse(host.dataset.dragonLandingSurvey || '[]')});
    arrivalPin=world.pinAt?.(target,'landing');
    if(world.registry&&!arrivalPin){target=null;validity='rejected';return;}
    validity = 'valid';
    nextSiteCheck = 0;
    approachingVelocity.set(Math.sin(yaw) * speed, verticalSpeed, Math.cos(yaw) * speed);
    approachLevel = Math.max(root.position.y,target.y + TAKEOFF_CLEARANCE);
    approachAligned = false;
    setPhase('approach');
  }
  function keyDown(event) {
    if (!active() || !canControl() || event.metaKey || event.altKey ||
        event.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
    const key = event.key.toLowerCase();
    if (![' ', 'c', 'control', 'f', 'e'].includes(key) && !(combat && ['g', 'j'].includes(key))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    keys.add(key);
    if (event.repeat) return;
    if (key === 'g' && phase === 'flying' && !lowPass && combat?.canHunt()) {
      if (speed > 12 || !Number.isFinite(floorAt(root.position.x,root.position.z)) ||
          root.position.y - floorAt(root.position.x,root.position.z) > 16) {
        notice = 'Slow down and approach open ground for a hunting pass';
      } else {
        lowPass = true;
        glideAge = 0;
        notice = input.touchMode ? 'Use Hunt to bite or Climb to exit' : 'Hunting glide · C descend · G bite · Space climb out';
      }
    } else if (key === 'g') combat?.hunt(lowPass);
    else if (key === 'j') combat?.setKeyboard(true);
    else if (phase === 'mounted' && key === ' ') takeoff();
    else if (phase === 'mounted' && key === 'e') tryDismount();
    else if (key === 'f' && ['flying', 'approach', 'landing'].includes(phase)) requestLanding();
  }
  host.querySelector('canvas').addEventListener('wheel', event => {
    if (!active() || !canControl()) return;
    event.preventDefault();
    zoom = clamp(zoom * Math.exp(clamp(event.deltaY, -500, 500) * .0014), .48, 1.35);
  }, {passive:false, signal:listeners.signal});

  function clearKeys() {keys.clear(); combat?.clear();}
  function keyUp(event) {
    const key = event.key.toLowerCase();
    keys.delete(key);
    if (key === 'j') combat?.setKeyboard(false);
  }
  const has = (...names) => names.some(key => keys.has(key) || input.keys.has(key) || input.touch.has(key));

  function walk(dt) {
    const turn = combat.busy() ? 0 : Number(has('a', 'arrowleft')) - Number(has('d', 'arrowright'));
    const move = combat.busy() ? 0 : Number(has('w', 'arrowup')) - Number(has('s', 'arrowdown')) * .36;
    turnRate = ease(turnRate, turn * 1.55, 12, dt);
    speed = combat.busy() ? 0 : ease(speed, move * 2.8, 10, dt);
    const heading = yaw + turnRate * dt;
    next.set(root.position.x + Math.sin(heading) * speed * dt, root.position.y,
      root.position.z + Math.cos(heading) * speed * dt);
    const floor = space.walkAt(next, heading);
    if (floor !== null) {
      next.y = floor;
      root.position.copy(next);
      yaw = heading;
      if (Math.abs(speed) > .1 || Math.abs(turnRate) > .1) notice = '';
    } else { speed = 0; turnRate = 0; }
    animation.play(Math.abs(speed) > .15 || Math.abs(turnRate) > .22 ? 'Walk' : 'Idle');
  }
  function fly(dt) {
    if (lowPass) {
      glideAge += dt;
      if (has(' ') && space.airClear(root.position) && !combat?.biting()) { lowPass = false; notice = ''; }
    }
    const turn = Number(has('a', 'arrowleft')) - Number(has('d', 'arrowright'));
    const climb = Number(has(' ')) - Number(has('c', 'control'));
    const throttle = has('w', 'arrowup'), braking = has('s', 'arrowdown');
    const gliding = !throttle && !braking && speed > 7 && climb <= 0;
    turnRate = ease(turnRate, turn * (speed > 8 ? .94 : 1.23), 9, dt);
    yaw += turnRate * dt;
    const desiredSpeed = lowPass ? (braking ? 0 : throttle ? (has('shift') ? HUNT_SPEED : 5) : 0) : braking ? 0 : throttle ? (has('shift') ? 24 : 15) : 0;
    speed = ease(speed, desiredSpeed, braking ? 2.6 : throttle ? 1.28 : .48, dt);
    verticalSpeed = ease(verticalSpeed, lowPass ? climb * (climb > 0 ? 4 : 1.8) : climb ? climb * (climb > 0 ? 6.4 : 5.4) : gliding ? -.45 : 0, 3.2, dt);
    next.set(root.position.x + Math.sin(yaw) * speed * dt, root.position.y + verticalSpeed * dt,
      root.position.z + Math.cos(yaw) * speed * dt);
    // Sampled level glide reaches 0.37 m below origin. Allow 0.20 m for
    // small residual roll and clearance, only after the flap blend has ended.
    const lower = lowPass && glideAge > .55 ? .57 : undefined;
    if (space.routeClear(root.position, next, lower)) root.position.copy(next);
    else if (lowPass && verticalSpeed < 0 && space.routeClear(root.position, next.setY(root.position.y), lower)) {
      // At the glide floor, holding descend still permits safe forward travel.
      root.position.copy(next);
      verticalSpeed = 0;
    } else {
      next.set(root.position.x, root.position.y + Math.max(0, verticalSpeed) * dt, root.position.z);
      if (space.verticalClear(next, -Infinity, lower)) root.position.copy(next);
      speed *= Math.exp(-6 * dt);
      verticalSpeed = Math.max(0, verticalSpeed);
      notice = lowPass && !input.touchMode ? 'Low pass · G bite · Space climb out' : 'Clearance limit. Climb or turn';
    }
    if (notice.startsWith('Clearance') && (climb > 0 || turn)) notice = '';
    body.rotation.z = ease(body.rotation.z, reduced() || lowPass ? 0 : turnRate * -.32 * Math.min(1, speed / 8), 5, dt);
    body.rotation.x = ease(body.rotation.x, lowPass ? 0 : -verticalSpeed * .045, 4, dt);
    animation.play(lowPass || gliding ? 'Fly Glide' : hoverFlightClip(animation.name,speed,verticalSpeed));
  }
  function validSite(dt) {
    nextSiteCheck -= dt;
    if (nextSiteCheck > 0) return true;
    nextSiteCheck = .12;
    const survey = {};
    const region = world.registry.regions.get(target.regionId);
    const site = space.landingAt(target.x, target.z,survey,target.y+.65,target.surfaceId);
    const heightDelta = site ? site.y - target.y : null;
    const wildlife = Boolean(site && occupied(site));
    const exit = site && space.dismountAt(site,yaw);
    const reason = region.detail !== target.generation ? 'Collision generation changed' : !site ? survey.reason :
      Math.abs(heightDelta) >= .04 ? 'Surface height changed' : wildlife ? 'Occupied by wildlife' :
      !exit ? 'No supported dismount' : null;
    lastLandingFault=reason;
    if (reason) world.landingEvent?.({requestId, phase:'recheck', region:target.regionId, surface:target.surfaceId,
      generation:world.generationOf?.(region), heightDelta, wildlife, dismount:Boolean(exit), survey, reason});
    return !reason;
  }
  function approach(dt) {
    if (!validSite(dt)) { goAround('Landing aborted: '+lastLandingFault); return; }
    if(!approachAligned && Math.hypot(root.position.x-target.x,root.position.z-target.z)<.055 &&
        Math.abs(root.position.y-approachLevel)<.055 && approachingVelocity.lengthSq()<.04)approachAligned=true;
    // Site selection checks level alignment first, followed by a vertical descent.
    launchTop.set(target.x,approachAligned?target.y+TAKEOFF_CLEARANCE:approachLevel,target.z);
    next.subVectors(launchTop, root.position);
    const distance = next.length();
    const stepSpeed = Math.min(8, distance * 2.7);
    next.multiplyScalar(stepSpeed / Math.max(distance, .001));
    approachingVelocity.lerp(next, 1 - Math.exp(-7 * dt));
    next.copy(root.position).addScaledVector(approachingVelocity, dt);
    if (root.position.y >= launchTop.y && next.y < launchTop.y) next.y = launchTop.y;
    if(!space.routeClear(root.position,next)){
      world.landingEvent?.({requestId,phase:'path-blocked',aligned:approachAligned,region:target.regionId,
        surface:target.surfaceId,at:root.position.toArray(),next:next.toArray()});
      goAround('Landing path obstructed');
      return;
    }
    root.position.copy(next);
    speed = Math.hypot(approachingVelocity.x, approachingVelocity.z);
    verticalSpeed = approachingVelocity.y;
    animation.play('Fly Hover');
    if (approachAligned && distance < .085 && approachingVelocity.lengthSq() < .18) {
      landingStart = root.position.y;
      animation.play('Land', .19);
      setPhase('landing');
    }
  }
  function followDragon(dt) {
    const feedingView = combat?.busy() && onGround();
    let orbit = input.yaw;
    const naturalOrbit = Math.atan2(Math.sin(orbit), Math.cos(orbit));
    if (feedingView && !reduced() && Math.abs(naturalOrbit) < 1.67) {
      orbit += (1.67 - Math.abs(naturalOrbit)) * Math.sign(naturalOrbit || 1);
    }
    if (lowPass && !reduced() && Math.abs(naturalOrbit) < .48) orbit += (.48 - Math.abs(naturalOrbit)) * Math.sign(naturalOrbit || 1);
    const angle = Math.atan2(Math.sin(yaw + orbit - cameraYaw), Math.cos(yaw + orbit - cameraYaw));
    cameraYaw += angle * (1 - Math.exp(-(feedingView ? 8 : 5) * dt));
    const distance = zoom * (feedingView ? 6.4 : active() && onGround() ? 9.7 : 11.2 + clamp(speed * .07, 0, 1.35));
    focus.copy(root.position);
    focus.y += onGround() ? 1.68 : 2.0;
    if (!onGround() && !reduced()) {
      const lead = clamp((speed - 2) * .16,0,2.3) * Math.min(zoom,1);
      focus.x += Math.sin(yaw) * lead;
      focus.z += Math.cos(yaw) * lead;
    }
    if (feedingView || (onGround() && combat?.fighting && zoom < .78)) {
      focus.x += Math.sin(yaw) * 1.45;
      focus.y -= .56;
      focus.z += Math.cos(yaw) * 1.45;
    }
    cameraFocus.lerp(focus, 1 - Math.exp(-8 * dt));
    desired.set(cameraFocus.x - Math.sin(cameraYaw) * distance, cameraFocus.y + (feedingView ? 1.6 : 2.45) + input.pitch * 4.5,
      cameraFocus.z - Math.cos(cameraYaw) * distance);
    cameraPosition.lerp(desired, 1 - Math.exp(-6 * dt));
    camera.position.copy(cameraPosition);
    const length = cameraFocus.distanceTo(camera.position);
    let clear = Math.min(clearance(cameraFocus, camera.position, world.obstacles), space.cliffDistance(cameraFocus, camera.position));
    for (let i = 1; !world.registry && i <= 12; i++) {
      next.lerpVectors(cameraFocus, camera.position, i / 12);
      if (next.y < space.heightAt(next.x, next.z) + .35) { clear = Math.min(clear, length * (i - 1) / 12); break; }
    }
    if (clear < length - .03) camera.position.lerpVectors(cameraFocus, camera.position, Math.max(.06, (clear - .25) / length));
    cameraDistance = camera.position.distanceTo(cameraFocus);
    camera.lookAt(cameraFocus);
  }
  function update(dt) {
    const control = canControl();
    status.hidden = !control;
    const player = actor()?.root.position;
    if (dt <= 0) {combat?.clear(); return;}
    elapsed += dt;
    if (phase === 'mounting' && elapsed >= MOUNT_TIME) setPhase('mounted');
    else if (phase === 'takeoff') {
      const height = lastGround.y + TAKEOFF_CLEARANCE * smooth((elapsed - .42) / (takeoffTime - .42));
      if (space.verticalClear(next.set(root.position.x, height, root.position.z), lastGround.y)) {
        verticalSpeed = (height - root.position.y) / dt;
        root.position.y = height;
      } else goAround('Takeoff path obstructed');
      if (phase === 'takeoff' && elapsed >= takeoffTime) setPhase('flying');
    } else if (phase === 'mounted' && combat && control) walk(dt);
    else if (phase === 'flying') fly(dt);
    else if (phase === 'approach') approach(dt);
    else if (phase === 'landing') {
      if (!validSite(dt)) goAround('Landing aborted: '+lastLandingFault);
      else {
        const t = smooth(elapsed / (.73 * landingTime));
        next.lerpVectors(root.position, target, Math.min(1, dt * 9));
        if (t === 1) next.copy(target);
        next.y = T.MathUtils.lerp(landingStart, target.y, t);
        verticalSpeed = (next.y - root.position.y) / dt;
        root.position.copy(next);
        if (elapsed >= landingTime) {
          lastGround.copy(target);
          lastYaw = yaw;
          verticalSpeed = speed = turnRate = 0;
          animation.play('Idle', .26);
          world.landingEvent?.({requestId, phase:'touchdown', region:target.regionId, surface:target.surfaceId, at:target.toArray()});
          setPhase('mounted', 'Landed');
          target = null;
        }
      }
    } else if (phase === 'goAround') {
      verticalSpeed = ease(verticalSpeed, 4, 6, dt);
      const y = Math.min(abortHeight, root.position.y + Math.max(0, verticalSpeed) * dt);
      next.set(root.position.x, y, root.position.z);
      if (space.verticalClear(next, abortFloor)) root.position.copy(next);
      else {verticalSpeed = 0; setPhase('flying', 'Clearance limited. Turn away');}
      if (root.position.y >= abortHeight) setPhase('flying');
    } else if (phase === 'dismounting' && elapsed >= DISMOUNT_TIME) {
      restoreExplorer(dismount, yaw);
      setPhase('grounded');
    }
    if (phase !== 'flying' && !onGround()) {
      body.rotation.x = ease(body.rotation.x, 0, 6, dt);
      body.rotation.z = ease(body.rotation.z, 0, 6, dt);
    }
    root.rotation.y = yaw;
    const begin = performance.now();
    combat?.restorePose();
    animation.update(dt, animation.name === 'Fly Flap' ? .89 + clamp(speed / 55, 0, .44) :
      animation.name === 'Walk' ? (speed < -.05 ? -1 : 1) * clamp(Math.max(Math.abs(speed), Math.abs(turnRate) * .65) / 2.5, .23, 1.2) : 1);
    const afterMixer = performance.now();
    mixerMs = ease(mixerMs, afterMixer - begin, 4, dt);
    fitGround(dt);
    combat?.update({dt, control, locomotion: phase, lowPass, speed, clip: animation.name, clipTime: animation.time});
    const ikStart = performance.now();
    pilotOnSaddle(dt);
    poseMs = ease(poseMs, performance.now() - ikStart, 4, dt);
    if (active()) followDragon(dt);
    if (control) report(player);
    if(world.registry){host.dataset.dragonId=root.uuid;host.dataset.worldScene=world.scene.uuid;host.dataset.dragonTargetRegion=target?.regionId??'';}
    host.dataset.dragonPosition = root.position.toArray().map(n => n.toFixed(2)).join(',');
    host.dataset.dragonLowPass = String(lowPass);
    host.dataset.dragonHeading = yaw.toFixed(3);
    host.dataset.dragonSpeed = speed.toFixed(2);
    host.dataset.dragonClip = animation.name;
    host.dataset.dragonClipTime = animation.time.toFixed(3);
    host.dataset.dragonGrounded = String(onGround());
    host.dataset.dragonLandingValidity = validity;
    host.dataset.dragonMountAvailable = String(canMount(player));
    host.dataset.dragonDismountAvailable = String(phase === 'mounted' && !combat?.busy() && !combat?.fighting);
    host.dataset.dragonRegion = space.regionAt(root.position.x, root.position.z) || 'airspace';
    host.dataset.dragonFootGaps = contactGap?.map(gap => gap.toFixed(3)).join(',') || '';
    host.dataset.dragonSurfaceGrade = onGround() ? surfaceGrade.toFixed(3) : '';
    host.dataset.dragonRiderContactError = riderError.toFixed(3);
    host.dataset.dragonMixerMs = mixerMs.toFixed(3);
    host.dataset.dragonPoseMs = poseMs.toFixed(3);
    host.dataset.dragonVerticalSpeed = verticalSpeed.toFixed(2);
    host.dataset.dragonBank = body.rotation.z.toFixed(3);
    host.dataset.dragonCameraDistance = active() ? cameraDistance.toFixed(2) : '';
  }
  setPhase('grounded');
  return {freeFlight: true, previewSpawn, initialYaw, get active() {return active();}, start, update, cancel, tryDismount, clearKeys, keyDown, keyUp, root,
    jump() {if (phase === 'mounted') takeoff();},
    interaction(p) {return phase === 'mounted' && !combat?.busy() && !combat?.fighting ? {kind: 'boarding', label: 'Dismount dragon'} :
      canMount(p) ? {kind: 'boarding', label: 'Mount dragon'} : null;},
    playerOptions(base) {
      const isTransit = (x, z) => space.regionAt(x, z) === 'transit';
      return {...base, heightAt: space.heightAt, bounds: space.walkBounds, isSafe: space.safe, collision: {
        blocked: (x, z, obstacles, r) => isTransit(x, z) ? base.collision.blocked(x, z, obstacles, r) : space.groundBlocked(x, z, obstacles, r),
        slide(p, dx, dz, obstacles) {
          if (isTransit(p.x, p.z)) {base.collision.slide(p, dx, dz, obstacles); return;}
          if (!space.groundBlocked(p.x + dx, p.z, obstacles)) p.x += dx;
          if (!space.groundBlocked(p.x, p.z + dz, obstacles)) p.z += dz;
        }
      }};
    },
    dispose() {
      if(!world.registry)cancel();
      groundPin?.();arrivalPin?.();
      listeners.abort();
      combat?.dispose();
      animation.dispose();
      saddle.dispose();
      platform?.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      root.removeFromParent();
      for (const skeleton of skeletons) skeleton.dispose();
      disposeAsset(asset);
      status.remove();
    }
  };
}
