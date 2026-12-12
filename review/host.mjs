import {installSignature} from '/signature/preview-actor.mjs';
import * as T from '../assets/js/vendor/three-atlas.module.js?v=16';
import {createCharacter} from '../assets/js/urban-atlas/character.js?v=50';
import {createFollowCamera} from '../assets/js/urban-atlas/camera.js?v=e1c';
import {clearDistance} from '../assets/js/floating-atlas/collision.js?v=73';
import {createFlightSpace} from './assets/js/floating-atlas/dragon-flight-space.js';
import {createDragonFlight} from './assets/js/floating-atlas/dragon-free-flight.js?v=horizon';
import {createDragonCombat} from './assets/js/floating-atlas/dragon-combat.js?v=horizon';
import {createInput} from './input.js?v=touch';
import {createRegionRegistry,distanceToBounds,queryBox} from './registry.mjs';
import {createTravelState} from './travel-state.mjs';
import {createRegionalWildlife} from './wildlife-service.mjs';
import {TRANSIT,MERCHANT,layout,limits} from './terrain.mjs';
import {readSave,writeSave} from './save.mjs';
import {createQuestSession,milestoneEvent} from './quest-session.mjs';
import {loadTransit} from './transit/index.mjs';
import {createHud} from './hud.mjs';
import {projectById} from '../assets/js/project-registry.js';

const params=new URLSearchParams(location.search);
const stage=document.querySelector('#stage'), canvas=stage.querySelector('canvas');
const title=document.querySelector('#field h1'), progress=document.querySelector('#progress');
const controls=document.querySelector('#controls'), prompt=document.querySelector('#action');
const touchInteract=stage.querySelector('.touch-interact');
const touchLift=stage.querySelector('.touch-lift'), touchSpeed=stage.querySelector('.touch-speed');
const touchLanding=stage.querySelector('.touch-landing');
const panel=document.querySelector('#panel'), research=document.querySelector('#research');
const soundButton=document.querySelector('#sound');
const hud=createHud(stage,params.get('ui'));
const transitProject=projectById('transit');
research.href=new URL('../'+transitProject.caseStudyUrl,import.meta.url);
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const abort=new AbortController(), listen={signal:abort.signal};
const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
renderer.toneMapping=T.ACESFilmicToneMapping;
renderer.toneMappingExposure=.96;
renderer.setPixelRatio(params.get('dpr')==='native'?Math.min(devicePixelRatio,1.5):1);
renderer.shadowMap.enabled=params.get('shadows')!=='0';
renderer.shadowMap.type=T.PCFSoftShadowMap;
const registry=createRegionRegistry(), {own,hunting}=createRegionalWildlife(registry);
const loads=[], landings=[], samples=[];
let transit,scene,dragon,explorer,proxy,previewFrame,preload,paused=false,muted=true,startClock=0,heldRegion,activeRegion,pin,
  wildlifeSave=null,resume=null,discovery,canEvict=false;
const merchant=registry.register({id:MERCHANT,...layout[MERCHANT],sound:{preset:'merchant',fadeDistance:120}});
const reviewOutfit=params.get('outfit')??'VAN';
const startAt=params.get('start');
const combatVariant=params.get('combat')??'native';
stage.dataset.outfit=reviewOutfit;
// Start-up used to download its large files one after another: the Transit island, then the explorer, then the outfit, then combat.
// Request the later ones now, in parallel, and let GLTFLoader parse those bytes when the start-up chain asks for the same URL
// (each entry is used once and then dropped, so nothing stays in memory). Any other URL, or a failed prefetch, loads exactly as before.
// ?prefetch=0 restores the old order (for comparison).
const prefetched=new Map();
if(params.get('prefetch')!=='0'){
  const ask=url=>{const href=new URL(url,import.meta.url).href;
    prefetched.set(href,fetch(href,{credentials:'same-origin'}).then(r=>{if(!r.ok)throw Error(r.status+' '+href);return r.arrayBuffer();}));};
  const combatEnabled=combatVariant&&(reviewOutfit==='VAN'||reviewOutfit==='ARC');
  ask('../assets/game/characters/urban-explorer/urban-explorer.glb');ask('../assets/game/characters/urban-explorer/jump-animations.glb');
  ask('../signature/signature.glb');ask(combatEnabled?'../combat/native.glb':'../signature/motion.glb');ask('./merchant-proxy.json');
  const load=T.GLTFLoader.prototype.load;
  T.GLTFLoader.prototype.load=function(url,onLoad,onProgress,onError){
    const href=new URL(url,location.href).href, bytes=prefetched.get(href);
    if(!bytes)return load.call(this,url,onLoad,onProgress,onError);
    prefetched.delete(href);
    bytes.then(buffer=>this.parse(buffer,href.slice(0,href.lastIndexOf('/')+1),onLoad,onError),
      ()=>load.call(this,url,onLoad,onProgress,onError));
  };
}
const takePrefetched=url=>{const href=new URL(url,import.meta.url).href,p=prefetched.get(href);prefetched.delete(href);return p;};
if(reviewOutfit==='ARC')stage.querySelector('.touch-attack').textContent='Cast';
function reviewStart() {
 const regions={
  merchant:{regionId:MERCHANT,surfaceId:'merchant-citadel/paving',position:[386.971763,27.01,119.97486],yaw:4.07},
  transit:{regionId:TRANSIT,surfaceId:'transit-kingdom/civic-paving',position:[15.06014,15.0399,69.93626],yaw:2.4},
  saddle:{regionId:TRANSIT,surfaceId:'transit-kingdom/terrain',position:[24.75,15.86,57.28],yaw:1.05},
 };
 const spot=regions[startAt];
 return spot?{safeDismount:spot,player:{id:'explorer',yaw:spot.yaw},dragon:{id:'jade-dragon',grounded:true,position:[27.52296,16.03871,56.62347]}}:null;
}
const saved=reviewStart()??readSave(sessionStorage), travel=createTravelState(registry,null);
let residents=saved?.merchantRoutines ?? null;
const questSession=createQuestSession(saved?.merchantQuest,save,
  detail=>window.dispatchEvent(new CustomEvent(milestoneEvent,{detail})));
let modalOwner,releaseModalPin;
const modal={
  acquire(owner){
    if(modalOwner && modalOwner!==owner)return;
    modalOwner=owner;
    releaseModalPin??=registry.pin(MERCHANT,'merchant-modal');
    clearInput();
    input.enabled=false;
  },
  release(owner){
    if(modalOwner!==owner)return;
    modalOwner=null;
    releaseModalPin?.();
    releaseModalPin=null;
    clearInput();
    input.enabled=!panel.open;
    if(input.enabled)canvas.focus({preventScroll:true});
  },
};
const merchantQuest=()=>activeRegion===MERCHANT&&merchant.state==='gameplay-ready'
  ?merchant.detail.quest:null;
let time=0,last=0; 
const survey={x:14,z:53};
function stageStatus(value){if(progress.textContent!==value)progress.textContent=value;}
const loadMessage = {
  unloaded:'Merchant Citadel is distant',
  'proxy-ready':'Merchant Citadel in the distance',
  loading:'Loading Merchant Citadel',
  'collision-ready':'Merchant terrain ready · preparing wildlife',
  'gameplay-ready':'Merchant Citadel ready',
  failed:'Merchant could not load · open sky is clear',
};

function regionAt(p,{walk=false}={}){
  return registry.surfacesNear(p.x,p.z,{min:p.y-(walk?2.5:.6),max:p.y+.55})
    .find(s=>s.groundSupport && registry.regions.get(s.regionId).state==='gameplay-ready');
}
function floors(x,z,y=Infinity){
  return registry.surfacesNear(x,z,{max:y+.6,min:y-2.5})
    .find(s=>s.groundSupport && registry.regions.get(s.regionId).state==='gameplay-ready');
}
function groundHeight(x,z){
  return floors(x,z,explorer?.root.position.y??16)?.y ?? -Infinity;
}
function inside(o,x,z,r){
  const a=o.oriented??{...o,rotation:0}, c=Math.cos(a.rotation), s=Math.sin(a.rotation), dx=x-o.x,dz=z-o.z;
  return Math.abs(dx*c-dz*s)<a.w/2+r&&Math.abs(dx*s+dz*c)<a.d/2+r;
}
function groundBlocked(x,z,_list,r=.34,y=explorer?.root.position.y??16){
  const p=floors(x,z,y);
  if(!p)return true;
  return registry.solidsIn(queryBox(x,p.y,z,r,p.y-.12,p.y+1.83))
    .some(o=>!o.cameraOnly&&o.h>p.y+.08&&inside(o,x,z,r));
}
const collision={blocked:groundBlocked,slide(p,dx,dz){
  const steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dz))/.1));
  for(let i=0;i<steps;i++){
    if(!groundBlocked(p.x+dx/steps,p.z))p.x+=dx/steps;
    if(!groundBlocked(p.x,p.z+dz/steps))p.z+=dz/steps;
  }
}};
const segmentBox=(a,b,padding)=>({min:{
  x:Math.min(a.x,b.x)-padding,y:Math.min(a.y,b.y)-padding,z:Math.min(a.z,b.z)-padding
},max:{x:Math.max(a.x,b.x)+padding,y:Math.max(a.y,b.y)+padding,z:Math.max(a.z,b.z)+padding}});
function cameraClearance(a,b){
  const length=a.distanceTo(b);
  const boxes=registry.solidsIn(segmentBox(a,b,.4),{camera:true});
  let clear=clearDistance(a,b,boxes,.29,()=>-Infinity);
  if(activeRegion===TRANSIT)clear=Math.min(clear,transit.town.clearance(a,b,boxes));
  for(let i=.35;i<clear;i+=.45){
    const t=i/length;
    if(registry.skyAt({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t-.25,z:a.z+(b.z-a.z)*t}).kind==='loaded-terrain'){
      return Math.max(.5,i-.4);
    }
  }
  return clear;
}
const follow=createFollowCamera({clearance:cameraClearance,distance:9.5});
const camera=follow.camera;
camera.far=1600;
function resize(){renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix();}
addEventListener('resize',resize,listen);
resize();
const canControl=()=>Boolean(explorer&&!paused&&!document.hidden&&!panel.open&&!modalOwner);
function clearInput(){input.clear();dragon?.clearKeys();explorer?.stop();}
function showPanel(heading,copy,{study=false}={}){
  clearInput();input.enabled=false;
  panel.querySelector('h2').textContent=heading;
  panel.querySelector('p').textContent=copy;
  research.hidden=!study;
  panel.showModal();
}
function pause(){if(!explorer||panel.open||modalOwner)return;paused=true;showPanel(...(hud?.copy.pause??['Exploration paused','Your preview resumes from the last supported ground position after a reload.']));}
function interact(event){
  if(!canControl())return;
  if(merchantQuest()?.use(event))return;
  if(dragon?.interaction(explorer.root.position)){dragon.start();return;}
  if(activeRegion!==TRANSIT)return;
  const p=explorer.root.position;
  if(transit.guild.interaction(p)){
    showPanel('Atlas Guild',transitProject.title+'. Explore the published case study for its maps, methods and results.',{study:true});
    return;
  }
  const site=nearDiscovery();
  if(site){
    discovery=transit.exploration.restoreDiscovery({...discovery,visited:[...discovery.visited,site.id]});
    showPanel(site.title,site.text);
    save();
  }
}
function label(element,value){if(element.textContent!==value)element.textContent=value;}
function nearDiscovery(){
  return explorer&&!dragon?.active&&activeRegion===TRANSIT
    ?transit.exploration.nearestDiscovery(explorer.root.position,explorer.movement.grounded,
      transit.town.heightAt,[],groundBlocked):null;
}
const input=createInput(canvas,stage,pause,{
  clear:clearInput,
  keyDown(event){
    if(!canControl())return;
    const key=event.key.toLowerCase();
    if(!muted)merchant.detail?.audio?.start();
    if(dragon?.active){dragon.keyDown(event);return;}
    const combat=explorer.combat;
    if(combat && ['x','j','f','c'].includes(key)){
      event.preventDefault();
      if(!event.repeat&&explorer.movement.grounded)
       combat.command({x:'equip',j:event.shiftKey?'heavy':'attack',f:'heavy',c:'dodge'}[key]);
      return;
    }
    if(key==='e'&&!event.repeat){event.preventDefault();interact(event);}
    if((key==='l'||key==='i')&&!event.repeat&&merchantQuest()?.journal(key))event.preventDefault();
  },
  keyUp(event){
    dragon?.keyUp(event);
    if(event.key.toLowerCase()==='j')explorer?.combat?.command('attack',false);
  },
});
document.querySelector('#pause').addEventListener('click',pause,listen);
let pressed=null;
canvas.addEventListener('pointerdown',event=>{
 if(event.pointerType!=='touch'&&event.button===0&&canControl()&&!dragon?.active&&explorer.combat)
  pressed={id:event.pointerId,x:event.clientX,y:event.clientY};
},listen);
canvas.addEventListener('pointercancel',event=>{if(pressed?.id===event.pointerId)pressed=null;},listen);
canvas.addEventListener('pointerup',event=>{
 if(pressed?.id!==event.pointerId)return;
 if(canControl()&&!dragon?.active&&explorer.movement.grounded&&
    Math.hypot(event.clientX-pressed.x,event.clientY-pressed.y)<5){
   explorer.combat?.command('attack');
   explorer.combat?.command('attack',false);
 }
 pressed=null;
},listen);
panel.addEventListener('close',()=>{paused=false;input.enabled=!modalOwner;clearInput();canvas.focus({preventScroll:true});},listen);
addEventListener('blur',clearInput,listen);
document.addEventListener('visibilitychange',clearInput,listen);
soundButton.addEventListener('click',()=>{
  muted=!muted;
  soundButton.setAttribute('aria-pressed',String(!muted));
  (soundButton.querySelector('.hud-label')??soundButton).textContent=muted?'Sound off':'Sound on';
  if(!muted && merchant.detail?.audio && !merchant.detail.audio.state.started)merchant.detail.audio.start();
  canvas.focus({preventScroll:true});
},listen);

async function makeProxy(){
  if(proxy)return;
  const early=takePrefetched('./merchant-proxy.json');
  let data=early&&await early.then(buffer=>JSON.parse(new TextDecoder().decode(buffer)),()=>null);
  if(!data){
    const res=await fetch('./merchant-proxy.json',{signal:abort.signal});
    if(!res.ok)throw Error('Merchant silhouette unavailable');
    data=await res.json();
  }
  const geometry=Object.getPrototypeOf(T.BoxGeometry);
  proxy=new T.Group();proxy.name='Merchant Citadel · distance silhouette';
  const colors={meadow:'#68845a',rock:'#777064',town:'#a47355',quay:'#8c775e'};
  for(const [name,row] of Object.entries(data)){
    const g=new geometry();
    g.setAttribute('position',new T.Float32BufferAttribute(row.position,3));
    g.setIndex(row.index);g.computeVertexNormals();
    const material=new T.MeshStandardMaterial({color:colors[name],roughness:1,side:T.DoubleSide});
    proxy.add(new T.Mesh(g,material));
  }
  const {x,y,z,yaw}=merchant.origin;
  proxy.position.set(x,y,z);proxy.rotation.y=yaw;scene.add(proxy);
  registry.proxyReady(MERCHANT);
}
let merchantModule;
function requestMerchant(){
  return registry.load(MERCHANT,async config=>{
    merchantModule??=import('./merchant-region.mjs?v=touch');
    const {loadMerchant}=await merchantModule;
    config.signal.throwIfAborted();
    await loadMerchant(T,{...config,scene,renderer,params,events:loads,own,
      getSave:()=>wildlifeSave,setSave:value=>wildlifeSave=value,
      questSession,modal,input,saveRoutines:value=>residents=value,readRoutines:()=>residents,
      getAudio:()=>muted?0:(registry.soundAt(camera.position).find(r=>r.regionId===MERCHANT)?.gain??0)});
  });
}
function streaming(p){
  const distance=distanceToBounds(p,merchant.bounds);
  if(distance<195)canEvict=true;
  const state=merchant.state;
  if(canEvict&&distance>251&&(state==='loading'||state==='collision-ready'||state==='gameplay-ready')){
    if(registry.unload(MERCHANT))registry.proxyReady(MERCHANT);
    return;
  }
  if(distance<195&&['proxy-ready','unloaded'].includes(state))requestMerchant();
  if(distance<195&&state==='failed'&&performance.now()-(registry.events.at(-1)?.ms??0)>8000)requestMerchant();
}
function save(){
  if(!dragon||!explorer||!travel.lastSafe)return false;
  const snapshot=travel.snapshot(
    {yaw:input.yaw},
    {position:dragon.root.position.toArray(),yaw:Number(stage.dataset.dragonHeading),grounded:stage.dataset.dragonGrounded==='true'},
    {transitDiscovery:discovery,merchant:merchant.detail?.snapshotWildlife?.()??wildlifeSave}
  );
  delete snapshot.quest; // B2's mock quest namespace is deliberately unused.
  return writeSave(sessionStorage,{...snapshot,merchantQuest:questSession.snapshot,
    merchantRoutines:merchant.detail?.snapshotResidents?.()??residents});
}
function clearDocument(event){
  save();
  if(event.persisted)return;
  abort.abort();cancelAnimationFrame(previewFrame);
  pin?.();dragon?.dispose();explorer?.dispose();explorer?.root.removeFromParent();
  registry.unload(MERCHANT);transit?.dispose();input.destroy();renderer.dispose();
}
addEventListener('pagehide',clearDocument,listen);
let sinceTelemetry=0,lastWalkSave=0,reviewCamera,warmedGeneration=null;
const focus=new T.Vector3(), offset=new T.Vector3(-85,110,75);
function frame(now){
  const wall=last?now-last:16.7,dt=Math.min(.05,wall/1000);
  last=now;
  const at=performance.now(),mounted=dragon?.active,point=mounted?dragon.root.position:explorer.root.position;
  if(explorer.signatureMounted!==Boolean(mounted)){
   explorer.signatureMounted=Boolean(mounted);
   explorer.wardrobe.mounted(Boolean(mounted));explorer.combat?.mounted(Boolean(mounted));
  }
  streaming(point);
  if(canControl()){
    time+=dt;
    input.updateCamera(dt);
    const jump=input.consumeActions().has('jump');
    if(!mounted){
      const nearby=registry.solidsIn(queryBox(point.x,point.y,point.z,3,point.y-1,point.y+5));
      explorer.update(dt,input,nearby,reduced(),{jump});
      follow.update(explorer.root,input,nearby,dt,reduced(),activeRegion===MERCHANT?6:9.5);
    }
    dragon?.update(dt);
  }
  const floor=regionAt(point,{walk:!mounted});
  if(floor&&!mounted&&explorer.movement.grounded){
    activeRegion=floor.regionId;
    if(heldRegion!==activeRegion){pin?.();heldRegion=activeRegion;pin=registry.pin(activeRegion,'explorer-ground');}
    if(now-lastWalkSave>1500&&!groundBlocked(point.x,point.z)&&travel.settled(point)){lastWalkSave=now;save();}
  }else if(mounted&&pin){pin();pin=null;heldRegion=null;}
  if(reviewCamera && !mounted){
    camera.position.fromArray(reviewCamera.position);
    camera.lookAt(...reviewCamera.target);
    camera.fov=reviewCamera.fov;
    camera.updateProjectionMatrix();
  }
  const ready=['collision-ready','gameplay-ready'].includes(merchant.state);
  if(merchant.state==='gameplay-ready'&&warmedGeneration!==merchant.detail?.generation){
    warmedGeneration=merchant.detail?.generation;
    renderer.compileAsync?.(scene,camera).catch(()=>{});
  }
  if(proxy)proxy.visible=!ready;
  const gain=registry.soundAt(camera.position).find(r=>r.regionId===MERCHANT)?.gain??0;
  merchant.detail?.tick(dt,time,camera,point,mounted,gain,
    !mounted&&activeRegion===MERCHANT&&floor?.regionId===MERCHANT&&explorer.movement.grounded);
  transit.update(time,dt,reduced(),camera,explorer.root.position);
  focus.set(point.x,point.y,point.z);
  transit.world.sun.target.position.lerp(focus,.09);
  transit.world.sun.position.copy(transit.world.sun.target.position).add(offset);
  hud?.frame(camera,point,stage.dataset.region,mounted);
  const submit=performance.now();
  renderer.render(scene,camera);
  if(params.has('qa')){
    const info=renderer.info;
    samples.push({t:now,wall,update:submit-at,submit:performance.now()-submit,phase:stage.dataset.dragonState,
      mech:stage.dataset.dragonClip,region:merchant.state,buf:[canvas.width,canvas.height],calls:info.render.calls,
      tris:info.render.triangles,geom:info.memory.geometries,tex:info.memory.textures,
      heap:performance.memory?.usedJSHeapSize,player:explorer.root.position.toArray(),
      dragon:dragon?.root.position.toArray(),yaw:Number(stage.dataset.dragonHeading),speed:Number(stage.dataset.dragonSpeed)});
    if(samples.length>80000)samples.shift();
  }
  sinceTelemetry+=wall;
  if(sinceTelemetry>=120){
    sinceTelemetry=0;
    title.textContent=mounted&&!floor?'Open sky':(floor?.regionId??activeRegion)===MERCHANT?'Merchant Citadel':'Transit Kingdom';
    stageStatus(loadMessage[merchant.state]);
    controls.hidden=Boolean(mounted);
    controls.textContent=activeRegion===MERCHANT?'WASD move · Shift run · Space jump · Drag to look · L ledger · I bag':
      'WASD move · Shift run · Space jump · Drag to look';
    if(explorer.combat&&!mounted){
      const combat=explorer.combat;
      stage.dataset.weaponState=combat.state;
      stage.dataset.weaponClip=combat.clip;
      stage.dataset.weaponGrip=String(combat.handoff);
      controls.textContent=reviewOutfit==='ARC'
       ?'WASD · Drag to look · X ready/lower staff · Hold/release J to cast · C roll'
       :'WASD · Drag to look · X draw/stow · J or click attack · F heavy · Hold K guard · C roll';
    }
    hud?.tick({title:title.textContent,merchant:merchant.state,ready:true,
      context:mounted?({mounted:'mounted',flying:'flying',goAround:'flying',takeoff:'flying',approach:'landing',landing:'landing'})[stage.dataset.dragonState]??null:explorer.combat?(reviewOutfit==='ARC'?'staff':'blade'):activeRegion===MERCHANT?'merchant':'transit'});
    const dragonInteraction=dragon?.interaction(explorer.root.position)?.label;
    const possible=canControl()&&!mounted&&(dragonInteraction||
      (activeRegion===TRANSIT&&transit.guild.interaction(explorer.root.position)?.label)||
      (nearDiscovery()&&'Observe the landscape'));
    const merchantTarget=merchantQuest()?.rpg.interact.state.focus;
    prompt.hidden=!possible||Boolean(merchantTarget);
    if(possible&&hud&&!input.touchMode){if(prompt.dataset.text!==possible){prompt.dataset.text=possible;prompt.replaceChildren(Object.assign(document.createElement('kbd'),{textContent:'E'}),' '+possible);}}
    else if(possible)label(prompt,input.touchMode?possible:'E · '+possible);
    if(input.touchMode){
      const phase=stage.dataset.dragonState;
      touchInteract.hidden=!canControl()||!(merchantTarget||possible||(mounted&&dragonInteraction));
      label(touchInteract,mounted?'Dismount':merchantTarget?.verb||(dragonInteraction?'Mount':'Interact'));
      label(touchLift,phase==='mounted'?'Take off':mounted?'Climb':'Jump');
      label(touchSpeed,mounted?'Boost':'Run');
      label(touchLanding,phase==='flying'?'Land':'Cancel');
    }
    stage.dataset.region=floor?.regionId??(mounted?'open-sky':activeRegion??TRANSIT);
    stage.dataset.merchant=merchant.state;
    stage.dataset.inputOwner=modalOwner?'merchant-panel':panel.open?'preview-panel':mounted?'dragon':'explorer';
    stage.dataset.playerPosition=explorer.root.position.toArray().join(',');
  }
  previewFrame=requestAnimationFrame(frame);
}

async function main(){
  transit=await loadTransit();
  scene=transit.world.scene;
  registry.register({id:TRANSIT,...layout[TRANSIT],resident:transit.detail,sound:{preset:'transit',fadeDistance:70}});
  discovery=transit.exploration.restoreDiscovery(saved?.wildlife?.transitDiscovery);
  wildlifeSave=saved?.wildlife?.merchant??null;
  preload=makeProxy().catch(error=>{loads.push({event:'proxy-error',reason:error.message});});
  if(saved?.safeDismount.regionId===MERCHANT)await requestMerchant();
  if(saved){
    const [x,y,z]=saved.safeDismount.position;
    const floor=regionAt({x,y,z},{walk:true});
    if(floor?.surfaceId===saved.safeDismount.surfaceId)resume={x,z,y:floor.y};
  }
  const start=resume??transit.town.spawn;
  const initialHeight=(x,z)=>floors(x,z,start.y??16)?.y??transit.town.heightAt(x,z);
  explorer=await createCharacter(scene,transit.world.materials,start,{heightAt:initialHeight,
    movementOptions:{heightAt:(x,z)=>explorer?groundHeight(x,z):initialHeight(x,z),collision,bounds:700,minY:-43,maxY:190,
      recoveryPoint:transit.town.spawn,isSafe:(x,z)=>!groundBlocked(x,z)}});
  await installSignature(explorer,reviewOutfit,combatVariant);
  stage.dataset.weapon=String(Boolean(explorer.combat));
  registry.identity('explorer',explorer.root);
  if(resume)input.yaw=saved.player.yaw??0;
  else input.yaw=transit.town.initialYaw;
  travel.settled(explorer.root.position);
  const world={scene,registry,limits,groundHeight,obstacles:[],flightTestPlatform:false,soundLevel:()=>muted?0:1,
    fireBlocks:o=>!o.cameraOnly||['roof','overhang','balcony','arch'].includes(o.group)||o.roof,
    pinAt(p,reason){
      const surfaceId=p.surfaceId, regionId=p.regionId;
      if(surfaceId&&regionId)return registry.pin(regionId,reason);
      const s=regionAt(p,{walk:true});
      return s&&registry.pin(s.regionId,reason);
    },
    onSettled(point){travel.settled(point);},
    generationOf:region=>region.detail?.generation??0,
    landingEvent(event){landings.push({atMs:performance.now(),...event});},
    restoredHome(space){
      if(!resume)return null;
      const [x,y,z]=saved.dragon.position;
      if(saved.dragon.grounded){
        const there=space.landingAt(x,z,undefined,y+.65);
        if(there)return there;
      }
      return space.landingAt(resume.x,resume.z,undefined,resume.y+.65);
    },
  };
  previewFrame=requestAnimationFrame(frame);
  // Prefetch on the next idle opportunity, while the player can walk around Transit.
  const net=navigator.connection, lightData=Boolean(net?.saveData)||/(^|-)2g$|^3g$/.test(net?.effectiveType??'');
  if(!params.has('manual-stream')&&!lightData){
    await preload;
    (window.requestIdleCallback??(cb=>setTimeout(cb,350)))(()=>{if(!abort.signal.aborted)requestMerchant();},{timeout:1200});
  }
  startClock=performance.now();
  dragon=await createDragonFlight({world,host:stage,camera,input,follow,actor:()=>explorer,spawn:resume??survey,
    reduced,canControl,clearance:cameraClearance,combatFactory:createDragonCombat,wildlife:hunting});
  stage.dataset.ready='true';
  const home=layout[TRANSIT].origin, citadel=layout[MERCHANT].origin;
  hud?.track([
    {id:'guild',label:'Atlas Guild',pos:transit.guild.root.position,show:(r,m)=>!m&&r===TRANSIT},
    {id:'dragon',label:'Jade dragon',pos:dragon.root.position,show:(r,m)=>!m},
    {id:'citadel',label:'Merchant Citadel',pos:citadel,show:r=>r!==MERCHANT},
    {id:'home',label:'Transit Kingdom',pos:home,show:r=>r!==TRANSIT},
  ]);
  if(params.has('qa'))window.R3B={renderer,scene,camera,registry,player:explorer,dragon,travel,loads,landings,samples,save,requestMerchant,
    get look(){return input.yaw;},
    get quest(){return merchant.detail?.quest?.rpg;},
    get townsfolk(){return merchant.detail?.api.npcs;},
    get questSnapshot(){return questSession.snapshot;},
    setReviewCamera(value){if(params.has('visual-only'))reviewCamera=value;},
    get tune(){return {activeRegion,dpr:renderer.getPixelRatio(),shadows:renderer.shadowMap.enabled};},
    canStand:(x,z,y)=>!groundBlocked(x,z,[],.38,y),
    surface:(x,z,y)=>floors(x,z,y),flightSpace:createFlightSpace(world),
    get age(){return performance.now()-startClock;}};
}
main().catch(error=>{stage.dataset.error=error.message;stageStatus(error.message);console.error(error);});
