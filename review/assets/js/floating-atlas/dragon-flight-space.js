import * as T from '../../../../assets/js/vendor/three-atlas.module.js?v=16';
import {safePosition} from '../../../../assets/js/floating-atlas/support.js?v=73';
import {blocked} from '../../../../assets/js/floating-atlas/collision.js?v=73';

export const testPlatform = Object.freeze({x: 124, y: 17, z: 47, radius: 15});
export const flightEnvelope = Object.freeze({radius: 6.1, lower: 3.2, upper: 6.7});
const previewBounds = Object.freeze({x: 180, z: 155, minY: 3, maxY: 135});
const foldedHull = [[0, 0, 1.05, 3.3], [0, 2, .65, 1.7], [0, -2, .85, 1.5], [0, -3.7, .48, 1],
  [-1.35, -.7, .56, 1.5], [1.35, -.7, .56, 1.5]];
const footprint = [[0, 0], ...[.52, 1].flatMap(r => Array.from({length: 12}, (_, i) => {
  const a = i * Math.PI / 6;
  return [Math.cos(a) * r, Math.sin(a) * r];
}))];

export function onTestPlatform(x, z, margin = 0) {
  return Math.hypot(x - testPlatform.x, z - testPlatform.z) <= testPlatform.radius - margin;
}

export function createFlightSpace(world, town) {
  // Loaded realms can supply {id, heightAt(x, z, margin), groundBlocked,
  // cliffs}. Return null outside supported ground, including the edge margin.
  const registry = world.registry;
  const box = (x,y,z,r,low=y-r,high=y+r) => ({min:{x:x-r,y:low,z:z-r},max:{x:x+r,y:high,z:z+r}});
  const island = world.flightGround || {id: 'transit', heightAt: (x, z) => safePosition(x, z) ?
    (town?.heightAt || world.groundHeight)(x, z) : null};
  const platform = {id: 'test-platform', heightAt: (x, z, margin) =>
    world.flightTestPlatform !== false && onTestPlatform(x, z, margin) ? testPlatform.y : null};
  const regions = () => world.flightRegions || [];
  const bounds = () => world.flightBounds || previewBounds;
  function surfaceAt(x,z,margin=0,hit,{min=-Infinity,max=Infinity,surfaceId}={}) {
    if(registry){
      const site=registry.surfacesNear(x,z,{min,max,margin,landing:true}).find(s=>!surfaceId||s.surfaceId===surfaceId);
      if(hit && site)Object.assign(hit,site,{region:registry.regions.get(site.regionId)});
      return site?.y ?? null;
    }
    let height = island.heightAt(x, z, margin), region = height === null ? null : island;
    const deck = platform.heightAt(x, z, margin);
    if (deck !== null && (height === null || deck > height)) { height = deck; region = platform; }
    for (const candidate of regions()) {
      const y = candidate.heightAt(x, z, margin);
      if (Number.isFinite(y) && (height === null || y > height)) { height = y; region = candidate; }
    }
    if (hit) hit.region = region;
    return height;
  }
  function heightAt(x, z) {
    if (registry) return registry.surfacesNear(x,z)[0]?.y ?? -Infinity;
    if (world.flightGround) return surfaceAt(x, z) ?? world.groundHeight(x, z);
    if (regions().length) return surfaceAt(x, z) ?? (town?.heightAt || world.groundHeight)(x, z);
    return onTestPlatform(x, z) ? testPlatform.y : (town?.heightAt || world.groundHeight)(x, z);
  }
  const safe = (x, z) => surfaceAt(x, z, .6) !== null;
  const blockers = () => world.obstacles;
  const cliffs = world.scene.getObjectByName('Chiseled geological strata / closed underside');
  const ray = new T.Raycaster(), direction = new T.Vector3();
  function solidAt(x, y, z, radius, bottom, top, survey) {
    for (const o of registry ? registry.solidsIn(box(x,y,z,survey?250:radius,y+bottom,y+top)) : blockers()) {
      if (o.h < y + bottom || (o.minY ?? -100) > y + top) continue;
      const dx = x - o.x, dz = z - o.z, a = o.oriented;
      const c = Math.cos(a?.rotation || 0), s = Math.sin(a?.rotation || 0);
      const u = Math.max(0, Math.abs(dx * c - dz * s) - (a?.w || o.w) / 2);
      const v = Math.max(0, Math.abs(dx * s + dz * c) - (a?.d || o.d) / 2);
      const clearance = Math.hypot(u,v);
      if (survey) survey.obstacleDistance = Math.min(survey.obstacleDistance ?? Infinity, clearance);
      if (clearance < radius) return true;
    }
    return false;
  }
  function landingAt(x,z,survey,max=Infinity,surfaceId) {
    const site={};
    const y=surfaceAt(x,z,.6,site,{max,surfaceId});
    if(registry && survey && y===null) {
      const p={x,y:Number.isFinite(max)?max:0,z};
      const known=[...registry.regions.values()].find(r=>x>=r.bounds.min.x && x<=r.bounds.max.x &&
        z>=r.bounds.min.z && z<=r.bounds.max.z && r.state!=='gameplay-ready');
      Object.assign(survey,p,{region:known?.id,reason:known?'region '+known.state:'unsupported center'});
      return null;
    }
    if (survey) Object.assign(survey,{x,y,z,relief:0,region:site.region?.id,surface:site.surfaceId,edgeClearance:site.edgeClearance,slope:site.normal ? Math.hypot(site.normal.x,site.normal.z)/site.normal.y : null});
    if (y === null) { if (survey) survey.reason = 'unsupported center'; return null; }
    const sample = {};
    for (const [dx, dz] of footprint) {
      const sx = x + dx * flightEnvelope.radius, sz = z + dz * flightEnvelope.radius;
      const h = surfaceAt(sx, sz, .6, sample,{surfaceId:site.surfaceId,max:y+.65});
      if (h === null || sample.region !== site.region) { if (survey) Object.assign(survey,{reason:'unsupported footprint',failedPoint:[sx,sz]}); return null; }
      const rise = Math.abs(h-y);
      if (survey) survey.relief = Math.max(rise,survey.relief);
      if (rise > .64) { if (survey) survey.reason = 'surface relief'; return null; }
    }
    if (solidAt(x, y, z, flightEnvelope.radius, -.15, flightEnvelope.upper + 5,survey)) {
      if (survey) survey.reason = 'solid in wing envelope';
      return null;
    }
    if (survey) survey.reason = 'footprint clear';
    return Object.assign(new T.Vector3(x,y,z), {surfaceId:site.surfaceId,regionId:site.regionId});
  }
  function verticalClear(p, ground = -Infinity, lower = flightEnvelope.lower) {
    const limits = bounds();
    if (registry && ['x','y','z'].some(k=>p[k]<world.limits.min[k]||p[k]>world.limits.max[k])) return false;
    if (!registry && (Math.abs(p.x) > limits.x || Math.abs(p.z) > limits.z || p.y > limits.maxY || p.y < limits.minY)) return false;
    if (solidAt(p.x, p.y, p.z, flightEnvelope.radius, -lower, flightEnvelope.upper)) return false;
    for (const [dx, dz] of footprint) {
      const x=p.x+dx*flightEnvelope.radius,z=p.z+dz*flightEnvelope.radius;
      const floor=Math.max(ground+.64,p.y-lower);
      if(registry ? registry.surfacesNear(x,z,{min:floor+1e-5}).some(s=>s.underside<=p.y+flightEnvelope.upper)
        : heightAt(x,z)>floor) return false;
    }
    return true;
  }
  const airClear = p => verticalClear(p);
  function cliffDistance(from, to) {
    direction.subVectors(to, from);
    const length = direction.length();
    if (length < 1e-5) return length;
    ray.set(from, direction.divideScalar(length));
    ray.far = length;
    let nearest = cliffs ? ray.intersectObject(cliffs, false)[0]?.distance ?? length : length;
    if(registry){
      const b={min:{x:Math.min(from.x,to.x),y:Math.min(from.y,to.y),z:Math.min(from.z,to.z)},
        max:{x:Math.max(from.x,to.x),y:Math.max(from.y,to.y),z:Math.max(from.z,to.z)}};
      for(const mesh of registry.cliffMeshes(b)) nearest=Math.min(nearest,ray.intersectObject(mesh,true)[0]?.distance??length);
      return nearest;
    }
    for (const region of [island, ...regions()]) {
      for (const mesh of region.cliffs || []) nearest = Math.min(nearest, ray.intersectObject(mesh, true)[0]?.distance ?? length);
    }
    return nearest;
  }
  function routeClear(from, to, lower = flightEnvelope.lower) {
    const sample = new T.Vector3();
    const steps = Math.max(1, Math.ceil(from.distanceTo(to) / 1.2));
    for (let i = 1; i <= steps; i++) {
      if (!verticalClear(sample.lerpVectors(from, to, i / steps), -Infinity, lower)) return false;
    }
    return cliffDistance(from, to) >= from.distanceTo(to) - .01;
  }
  function groundBlocked(x,z,obstacles,radius=.34,near=Infinity) {
    const hit={};
    const y=surfaceAt(x,z,radius+.35,hit,{max:near+.65,min:near===Infinity?-Infinity:near-.65});
    if(y===null)return true;
    if(registry){
      return registry.solidsIn(box(x,y,z,radius,y-.15,y+1.9)).some(o=>{
        if(o.cameraOnly)return false;
        const a=o.oriented??{...o,rotation:0},c=Math.cos(a.rotation),s=Math.sin(a.rotation),dx=x-o.x,dz=z-o.z;
        return Math.abs(dx*c-dz*s)<a.w/2+radius && Math.abs(dx*s+dz*c)<a.d/2+radius;
      });
    }
    if (hit.region !== island || world.flightGround) return hit.region.groundBlocked?.(x, z, obstacles, radius) ?? false;
    return blocked(x, z, obstacles, radius);
  }
  function riderPathClear(from, to) {
    for (let i = 1; i <= 6; i++) {
      const t = i / 6, x = T.MathUtils.lerp(from.x, to.x, t), z = T.MathUtils.lerp(from.z, to.z, t);
      const y=registry ? surfaceAt(x,z,.6,{}, {max:to.y+.5,min:to.y-.5}) : heightAt(x,z);
      if(y===null || Math.abs(y-to.y)>.50 || groundBlocked(x,z,blockers(),.38,to.y))return false;
    }
    return true;
  }
  function dismountAt(position, yaw) {
    const dx = Math.cos(yaw), dz = -Math.sin(yaw);
    for (const side of [-1, 1]) {
      const x = position.x + dx * 2.65 * side, z = position.z + dz * 2.65 * side;
      const y=registry ? surfaceAt(x,z,.6,{}, {max:position.y+.45,min:position.y-.45}) : heightAt(x,z);
      if(y===null)continue;
      const exit = new T.Vector3(x, y, z);
      if (safe(x, z) && Math.abs(y - position.y) < .45 && !groundBlocked(x, z, blockers(), .46,position.y) &&
          riderPathClear(exit, position)) return exit;
    }
    return null;
  }
  const regionAt = (x, z) => {
    const hit = {};
    surfaceAt(x, z, 0, hit);
    return hit.region?.id;
  };
  // Ground movement uses the folded body, separately from the full wing sweep
  // required for takeoff or landing. Sample the front, flanks and tail on turns.
  function walkAt(position, yaw) {
    const {x, z} = position, site={}, y = surfaceAt(x,z,.6,site,{max:position.y+.23,min:position.y-.23});
    if (y === null || Math.abs(y - position.y) > .23) return null;
    const s = Math.sin(yaw), c = Math.cos(yaw);
    for (const [u, v, r, top] of foldedHull) {
      const sx = x + u * c + v * s, sz = z - u * s + v * c;
      const h = surfaceAt(sx,sz,r+.45,{}, {surfaceId:site.surfaceId,max:y+.56,min:y-.56});
      if (h === null || Math.abs(h - y) > .56 || solidAt(sx, y, sz, r, .10, top)) return null;
    }
    return y;
  }
  return {heightAt, floorAt:(x,z,y)=>registry ? surfaceAt(x,z,0,{}, {max:y+.8})??-Infinity : heightAt(x,z), safe, landingAt, airClear, verticalClear, routeClear, cliffDistance, dismountAt, groundBlocked,
    riderPathClear, regionAt, walkAt, get walkBounds() { return Math.max(bounds().x, bounds().z); }};
}

export function createTestPlatform(scene) {
  const {x, y, z, radius} = testPlatform;
  const root = new T.Group();
  root.name = 'Temporary flight-test platform';
  root.position.set(x, y, z);
  const ground = new T.Mesh(new T.CylinderGeometry(radius, radius, 1, 48),
    new T.MeshStandardMaterial({color: '#aaa492', roughness: .94}));
  ground.position.y = -.5;
  ground.receiveShadow = true;
  root.add(ground);
  const rock = new T.Mesh(new T.CylinderGeometry(radius, 4, 12, 18),
    new T.MeshStandardMaterial({color: '#687871', roughness: 1, flatShading: true}));
  rock.position.y = -7;
  root.add(rock);
  const ring = new T.Mesh(new T.TorusGeometry(radius - .75, .095, 6, 64),
    new T.MeshBasicMaterial({color: '#c8b789', side: T.DoubleSide}));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = .015;
  root.add(ring);
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 512;
  labelCanvas.height = 128;
  const context = labelCanvas.getContext('2d');
  context.fillStyle = '#263b34';
  context.fillRect(0, 0, 512, 128);
  context.fillStyle = '#f7e7b7';
  context.font = 'bold 30px system-ui';
  context.textAlign = 'center';
  context.fillText('FLIGHT TEST PLATFORM', 256, 58);
  context.font = '20px system-ui';
  context.fillText('Temporary landing surface', 256, 91);
  const texture = new T.CanvasTexture(labelCanvas);
  texture.colorSpace = T.SRGBColorSpace;
  const sign = new T.Mesh(new T.PlaneGeometry(6, 1.5),
    new T.MeshBasicMaterial({map: texture, side: T.DoubleSide}));
  sign.position.set(0, 1.25, -radius + 1);
  root.add(sign);
  scene.add(root);
  return {root, dispose() {
    root.removeFromParent();
    root.traverse(o => {o.geometry?.dispose(); o.material?.dispose();});
    texture.dispose();
  }};
}
