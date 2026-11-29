"""R3-A overlay applied only to temporary copies of the frozen R2.3 preview."""
from pathlib import Path

def edit(path, replacements):
    text=path.read_text()
    for old,new in replacements:
        if text.count(old)!=1:
            raise RuntimeError(f'{path.name}: expected one adapter anchor for {old[:100]}')
        text=text.replace(old,new)
    path.write_text(text)

def region_modules(runtime, scene):
    edit(runtime/'dragon-flight-space.js',[
        ("  const island = world.flightGround", "  const registry = world.registry;\n  const box = (x,y,z,r,low=y-r,high=y+r) => ({min:{x:x-r,y:low,z:z-r},max:{x:x+r,y:high,z:z+r}});\n  const island = world.flightGround"),
        ("  function surfaceAt(x, z, margin = 0, hit) {", """  function surfaceAt(x,z,margin=0,hit,{min=-Infinity,max=Infinity,surfaceId}={}) {
    if(registry){
      const site=registry.surfacesNear(x,z,{min,max,margin,landing:true}).find(s=>!surfaceId||s.surfaceId===surfaceId);
      if(hit && site)Object.assign(hit,site,{region:registry.regions.get(site.regionId)});
      return site?.y ?? null;
    }"""),
        ("    if (world.flightGround) return surfaceAt", "    if (registry) return registry.surfacesNear(x,z)[0]?.y ?? -Infinity;\n    if (world.flightGround) return surfaceAt"),
        ("    for (const o of blockers()) {", "    for (const o of registry ? registry.solidsIn(box(x,y,z,survey?250:radius,y+bottom,y+top)) : blockers()) {"),
        ("  function landingAt(x, z, survey) {\n    const site = {};\n    const y = surfaceAt(x, z, .6, site);", """  function landingAt(x,z,survey,max=Infinity,surfaceId) {
    const site={};
    const y=surfaceAt(x,z,.6,site,{max,surfaceId});
    if(registry && survey && y===null) {
      const p={x,y:Number.isFinite(max)?max:0,z};
      const known=[...registry.regions.values()].find(r=>x>=r.bounds.min.x && x<=r.bounds.max.x &&
        z>=r.bounds.min.z && z<=r.bounds.max.z && r.state!=='gameplay-ready');
      Object.assign(survey,p,{region:known?.id,reason:known?'region '+known.state:'unsupported center'});
      return null;
    }"""),
        ("const h = surfaceAt(sx, sz, .6, sample);","const h = surfaceAt(sx, sz, .6, sample,{surfaceId:site.surfaceId,max:y+.65});"),
        ("if (sample.region !== site.region)", "if (h === null || sample.region !== site.region)"),
        ("    return new T.Vector3(x, y, z);","    return Object.assign(new T.Vector3(x,y,z), {surfaceId:site.surfaceId,regionId:site.regionId});"),
        ("    if (Math.abs(p.x) > limits.x", """    if (registry && ['x','y','z'].some(k=>p[k]<world.limits.min[k]||p[k]>world.limits.max[k])) return false;
    if (!registry && (Math.abs(p.x) > limits.x"""),
        ("p.y < limits.minY) return false;", "p.y < limits.minY)) return false;"),
        ("      if (heightAt(p.x + dx * flightEnvelope.radius, p.z + dz * flightEnvelope.radius) > Math.max(ground + .64, p.y - lower)) return false;", """      const x=p.x+dx*flightEnvelope.radius,z=p.z+dz*flightEnvelope.radius;
      const floor=Math.max(ground+.64,p.y-lower);
      if(registry ? registry.surfacesNear(x,z,{min:floor+1e-5}).some(s=>s.underside<=p.y+flightEnvelope.upper)
        : heightAt(x,z)>floor) return false;"""),
        ("    for (const region of [island, ...regions()]) {", """    if(registry){
      const b={min:{x:Math.min(from.x,to.x),y:Math.min(from.y,to.y),z:Math.min(from.z,to.z)},
        max:{x:Math.max(from.x,to.x),y:Math.max(from.y,to.y),z:Math.max(from.z,to.z)}};
      for(const mesh of registry.cliffMeshes(b)) nearest=Math.min(nearest,ray.intersectObject(mesh,true)[0]?.distance??length);
      return nearest;
    }
    for (const region of [island, ...regions()]) {"""),
        ("  function groundBlocked(x, z, obstacles, radius = .34) {\n    const hit = {};\n    if (surfaceAt(x, z, radius + .35, hit) === null) return true;", """  function groundBlocked(x,z,obstacles,radius=.34,near=Infinity) {
    const hit={};
    const y=surfaceAt(x,z,radius+.35,hit,{max:near+.65,min:near===Infinity?-Infinity:near-.65});
    if(y===null)return true;
    if(registry){
      return registry.solidsIn(box(x,y,z,radius,y-.15,y+1.9)).some(o=>{
        if(o.cameraOnly)return false;
        const a=o.oriented??{...o,rotation:0},c=Math.cos(a.rotation),s=Math.sin(a.rotation),dx=x-o.x,dz=z-o.z;
        return Math.abs(dx*c-dz*s)<a.w/2+radius && Math.abs(dx*s+dz*c)<a.d/2+radius;
      });
    }"""),
        ("      if (!safe(x, z) || Math.abs(heightAt(x, z) - to.y) > .50 || groundBlocked(x, z, blockers(), .38)) return false;",
         "      const y=registry ? surfaceAt(x,z,.6,{}, {max:to.y+.5,min:to.y-.5}) : heightAt(x,z);\n      if(y===null || Math.abs(y-to.y)>.50 || groundBlocked(x,z,blockers(),.38,to.y))return false;"),
        ("      const y = heightAt(x, z);\n      const exit", "      const y=registry ? surfaceAt(x,z,.6,{}, {max:position.y+.45,min:position.y-.45}) : heightAt(x,z);\n      if(y===null)continue;\n      const exit"),
        ("!groundBlocked(x, z, blockers(), .46)", "!groundBlocked(x, z, blockers(), .46,position.y)"),
        ("const {x, z} = position, y = surfaceAt(x, z, .6);", "const {x, z} = position, site={}, y = surfaceAt(x,z,.6,site,{max:position.y+.23,min:position.y-.23});"),
        ("const h = surfaceAt(sx, sz, r + .45);","const h = surfaceAt(sx,sz,r+.45,{}, {surfaceId:site.surfaceId,max:y+.56,min:y-.56});"),
        ("return {heightAt, safe, landingAt,","return {heightAt, floorAt:(x,z,y)=>registry ? surfaceAt(x,z,0,{}, {max:y+.8})??-Infinity : heightAt(x,z), safe, landingAt,")
    ])
    edit(runtime/'dragon-free-flight.js',[
        ("import {HUNT_SPEED}", "import {shapeHover,hoverFlightClip,sharedWingbeatPhase} from './dragon-hover.js';\nimport {HUNT_SPEED}"),
        ("return [name, mixer.clipAction(clip)];", "return [name, mixer.clipAction(name === 'Fly Hover' ? shapeHover(clip,model.quaternion) : clip)];"),
        ("    next.clampWhenFinished = once;", """    if (current && sharedWingbeatPhase(current.getClip().name,name)) {
      const progress=current.time/current.getClip().duration;
      next.time=progress*next.getClip().duration;
      transition=.32;
    }
    next.clampWhenFinished = once;"""),
        ("lowPass || gliding ? 'Fly Glide' : speed > 2 || climb > 0 ? 'Fly Flap' : 'Fly Hover'",
         "lowPass || gliding ? 'Fly Glide' : hoverFlightClip(animation.name,speed,verticalSpeed)"),
        ("  const space = createFlightSpace(world, town);","  const space = createFlightSpace(world,town);"),
        ("  world.scene.add(root);","  world.scene.add(root);\n  world.registry?.identity('jade-dragon',root);"),
        ("  let abortFloor;","  let abortFloor, groundPin, arrivalPin;\n  const floorAt=(x,z)=>space.floorAt(x,z,root.position.y);"),
        ("    phase = value;","""    phase = value;
    if(world.registry){
      if (['grounded','mounting','mounted','dismounting','takeoff'].includes(value)) {
        groundPin?.();
        groundPin=world.pinAt(root.position,value);
        const safe=value==='grounded' ? actor()?.root.position : space.dismountAt(root.position,yaw);
        if(safe)world.onSettled?.(safe);
      } else { groundPin?.();groundPin=null; }
      if(!['approach','landing','goAround'].includes(value)){arrivalPin?.();arrivalPin=null;}
    }"""),
        ("space.heightAt(x + dx * .74, z + dz * .74) - space.heightAt(x - dx * .74, z - dz * .74)","floorAt(x + dx * .74, z + dz * .74) - floorAt(x - dx * .74, z - dz * .74)"),
        ("space.heightAt(x + dz * .51, z - dx * .51) - space.heightAt(x - dz * .51, z + dx * .51)","floorAt(x + dz * .51, z - dx * .51) - floorAt(x - dz * .51, z + dx * .51)"),
        ("measure(space.heightAt, model.position.y)", "measure(floorAt, model.position.y)"),
        ("const floor = space.heightAt(x, z);","const floor = floorAt(x,z);"),
        ("shadow.position.y = floor - root.position.y + .028;", "if (Number.isFinite(floor))shadow.position.y = floor - root.position.y + .028;"),
        ("mountPath.y = space.heightAt(mountPath.x, mountPath.z);","mountPath.y=floorAt(mountPath.x,mountPath.z);"),
        ("const liftOrigin = space.landingAt(root.position.x, root.position.z);","const liftOrigin = space.landingAt(root.position.x, root.position.z,undefined,root.position.y+.65);"),
        ("return wildlife?.agents.some(a =>","return (wildlife?.agentsNear?.(site) ?? wildlife?.agents)?.some(a =>"),
        ("dz * v - dx * u, report);","dz * v - dx * u, report,root.position.y-3);"),
        ("    validity = 'valid';\n    nextSiteCheck","    arrivalPin=world.pinAt?.(target,'landing');\n    if(world.registry&&!arrivalPin){target=null;validity='rejected';return;}\n    validity = 'valid';\n    nextSiteCheck"),
        ("space.landingAt(target.x, target.z);","space.landingAt(target.x, target.z,undefined,target.y+.65,target.surfaceId);"),
        ("    for (let i = 1; i <= 12; i++) {", "    for (let i = 1; !world.registry && i <= 12; i++) {"),
        ("!space.regionAt(root.position.x, root.position.z) ||\n          root.position.y - space.heightAt(root.position.x, root.position.z) > 16",
         "!Number.isFinite(floorAt(root.position.x,root.position.z)) ||\n          root.position.y - floorAt(root.position.x,root.position.z) > 16"),
        ("    host.dataset.dragonPosition =","    if(world.registry){host.dataset.dragonId=root.uuid;host.dataset.worldScene=world.scene.uuid;host.dataset.dragonTargetRegion=target?.regionId??'';}\n    host.dataset.dragonPosition ="),
        ("      cancel();\n      listeners.abort();","      if(!world.registry)cancel();\n      groundPin?.();arrivalPin?.();\n      listeners.abort();")
    ])
    edit(runtime/'dragon-fire.js',[
        ("    for (const o of world.obstacles) {", """    const bounds={min:{x:origin.x-range,y:origin.y-range,z:origin.z-range},max:{x:origin.x+range,y:origin.y+range,z:origin.z+range}};
    for (const o of world.registry?.solidsIn(bounds) ?? world.obstacles) {"""),
        ("  function ray(origin", "  const terrainAt=(x,y,z)=>world.registry ? world.registry.skyAt({x,y,z}).kind==='loaded-terrain' : y<space.heightAt(x,z);\n  function ray(origin"),
        ("origin.y + dir.y * t - padding < space.heightAt(x, z)", "terrainAt(x,origin.y+dir.y*t-padding,z)"),
        ("origin.y + dir.y * m - padding < space.heightAt(origin.x + dir.x * m, origin.z + dir.z * m)",
         "terrainAt(origin.x+dir.x*m,origin.y+dir.y*m-padding,origin.z+dir.z*m)")
    ])
    edit(runtime/'dragon-combat.js',[
        ("  let airborneBite =", "  let lastWingClip;\n  let airborneBite ="),
        ("&& clipTime < lastWingTime) audio.flap();", "&& clip === lastWingClip && clipTime < lastWingTime) audio.flap();\n    lastWingClip=clip;"),
        ("  if (wildlife) wildlife.dragonPosition = root.position;","  if (wildlife) wildlife.dragonPosition = root.position;\n  const nearby=()=>wildlife.agentsNear?.(root.position)??wildlife.agents;"),
        ("      for (const prey of wildlife.agents) {","      for (const prey of nearby()) {"),
        ("\n    for (const prey of wildlife.agents) {","\n    for (const prey of nearby()) {"),
        ("      if (wildlife) delete wildlife.dragonPosition;","      if (wildlife) wildlife.dragonPosition=undefined;")
    ])
    edit(scene/'wildlife.js',[
        ("seed = 7, predators = false })","seed = 7, predators = false, assetFor })"),
        ("loader.loadAsync(url));","(assetFor ? Promise.resolve(assetFor(sp)) : loader.loadAsync(url)));"),
        ("  return { ctl, demo, build, agents, update, dragonNear", """  function snapshotRegion(){
    return {at:performance.now(),actors:agents.map(a=>({id:a.worldId,state:a.state,time:a.timer,
      position:a.pos.toArray(),yaw:a.yaw,fed:a.fed,log:[...a.log]}))};
  }
  function restoreRegion(save,now){
    for(const [i,row] of save.actors.entries()){
      const a=agents[i];
      if(!a || !row.id?.endsWith('/'+a.sp+'/'+i))continue;
      a.yaw=row.yaw;
      if(['DEAD','DYING','RESPAWN_PENDING'].includes(row.state)) {
        // Retire an offscreen corpse into its remaining respawn interval.
        const delay=Math.max(0,row.time-(now-save.at)/1000)+(row.state==='RESPAWN_PENDING'?0:20);
        despawnPrey(a,delay);
      } else if(groundOk(row.position[0],row.position[2]))settlePrey(a,{x:row.position[0],z:row.position[2]});
      a.fed=row.fed;
      a.log.splice(0,a.log.length,...row.log);
    }
  }
  function disposeRegion(){
    if(!assetFor)throw Error('Only leased fauna may use the region disposal path');
    for(const a of agents){
      restoreCoat(a);a.mixer.stopAllAction();a.mixer.uncacheRoot(a.model);
      const skeletons=new Set();
      a.root.traverse(o=>{if(o.isSkinnedMesh)skeletons.add(o.skeleton);});
      skeletons.forEach(s=>s.dispose());
    }
    blobs.removeFromParent();blobs.dispose();blobs.geometry.dispose();blobs.material.dispose();blobTex.dispose();
    group.removeFromParent();
  }
  return { snapshotRegion,restoreRegion,disposeRegion,ctl, demo, build, agents, update, dragonNear""")
    ])
    edit(scene/'ambient-audio.js',[
        ("st.volume * 0.9, ctx.currentTime","st.volume * 0.9 * (api.regionGain?.() ?? 1), ctx.currentTime"),
        ("  function update() {","  function update() {\n    if (api.regionGain) applyVolume();")
    ])
    edit(scene/'p2a.js',[
        ("import { createWildlife }","import {createPrototype} from '../validation/dragon-r3a/prototype.mjs';\nimport { createWildlife }"),
        ("const character = await createCharacter", """const multi=dragonCombatFlag && isl ? createPrototype(T,{scene,isl,walkObstacles:()=>walkObs,cameraObstacles:()=>camObs,
  clearDistance,createWildlife,params,host:$('#stage')}) : null;
let walkY=heightAt(spawn.x,spawn.z);
const surfaceHeight=(x,z)=>multi ? multi.groundHeight(x,z,walkY) : heightAt(x,z);
const multiCollision=multi?.collisionFor(()=>({y:walkY}));
const character = await createCharacter"""),
        ("{ heightAt, movementOptions: { collision: isl ? isl.collision : { blocked, slide }, bounds: isl ? isl.bounds : 130, minY: -30, maxY: 80, recoveryPoint: spawn, isSafe: isl ? isl.isSafe : () => true } }",
         "{heightAt:surfaceHeight,movementOptions:{collision:multiCollision ?? (isl?isl.collision:{blocked,slide}),bounds:multi?395:isl?isl.bounds:130,minY:-38,maxY:108,recoveryPoint:spawn,isSafe:(x,z)=>Number.isFinite(surfaceHeight(x,z))}}"),
        ("let dragon = null;","let dragon = null;\nmulti?.addFauna(wild);\nmulti?.registry.identity('explorer',character.root);"),
        ("const flightWorld = {","const flightWorld = multi?.world ?? {"),
        ("clearance: (a, b, list) => clearDistance(a, b, list, 0.28, heightAt), distance: 11.8",
         "clearance: multi?.clearance ?? ((a,b,list)=>clearDistance(a,b,list,.28,heightAt)), distance: 11.8"),
        ("{ params, canvas, input, heightAt, clearance: (a, b, list) => clearDistance(a, b, list, 0.28, heightAt), canLook:",
         "{params,canvas,input,heightAt:surfaceHeight,clearance:multi?.clearance ?? ((a,b,list)=>clearDistance(a,b,list,.28,heightAt)),canLook:"),
        ("clearance: (a, b) => clearDistance(a, b, camObs, .28, heightAt),","clearance: multi?.clearance ?? ((a,b)=>clearDistance(a,b,camObs,.28,heightAt)),"),
        ("combatFactory: createDragonCombat, wildlife: wild?.hunting","combatFactory: createDragonCombat, wildlife: multi?.hunting ?? wild?.hunting"),
        ("const count = wild?.hunting?.respawnAll() || 0;","const count = (multi?.hunting ?? wild?.hunting)?.respawnAll() || 0;"),
        ("    sim.motion = character.update(dt, input, walkObs, false, { jump });",
         "    walkY=character.root.position.y;\n    sim.motion = character.update(dt, input, walkObs, false, { jump });"),
        ("  dragon?.update(dt);","  walkY=character.root.position.y;\n  dragon?.update(dt);\n  multi?.tick(dt,character.root.position,camera.position,dragon?.active);"),
        ("      explorerPosition:","      explorerId:character.root.uuid,\n      explorerPosition:"),
        ("window.P2A = api;","window.P2A = api;\napi.multi=multi;"),
        ("if (!api.paused) { stepSim(dt); render(); }", """if (!api.paused) {
    const t=performance.now();
    stepSim(dt);
    if(multi)api.updateMs=performance.now()-t;
    render();
  }"""),
        ("if (isl) { const { installP3CTests }","if (api.audio && multi) api.audio.regionGain=()=>multi.gain;\nif (isl) { const { installP3CTests }")
    ])
