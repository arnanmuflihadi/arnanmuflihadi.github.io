import {buildEnvironment} from './merchant/environment.js';
import {installSkyQuay} from './merchant/sky-quay.js';
import {installTownLod} from './merchant/render-lod.js';
import {installTownPaving} from './merchant/town-paving.js';
import {createWildlife} from './merchant/wildlife.js';
import {installGait} from './merchant/wildlife-gait.js';
import {installFootLock} from './merchant/wildlife-footlock.js';
import {installAmbientAudio} from './merchant/ambient-audio.js';
import {createRegionIO} from './region-io.mjs';
import {attachMerchantRpg} from './merchant-rpg.mjs?v=touch';
import {surface,normalizeSolids} from './terrain.mjs';

function worldFauna(T,wild,region) {
  const step=new T.Vector3();
  const local = (v,target=step) => {
    if (!v) return undefined;
    const p=region.transform.local(v.x,v.z);
    return target.set(p.x,v.y-region.origin.y,p.z);
  };
  const agents=wild.agents.map(a=>{
    const p=new T.Vector3(), wrapped=Object.create(a);
    Object.defineProperty(wrapped,'pos',{get(){
      const v=region.transform.world(a.pos.x,a.pos.y,a.pos.z);
      return p.set(v.x,v.y,v.z);
    }});
    return wrapped;
  });
  const original=wild.hunting;
  const hunting={agents,respawnAll:()=>original.respawnAll(),
    set dragonPosition(p){
      wild.flightPoint=local(p,wild.flightPoint??new T.Vector3());
      original.dragonPosition=wild.flightPoint;
    }};
  for(const key of ['alive','eligible','capability','capture','release','burn','consume','finishGroundMeal']){
    hunting[key]=agent=>original[key](Object.getPrototypeOf(agent));
  }
  hunting.hold=(a,p,yaw,scale,dt)=>original.hold(Object.getPrototypeOf(a),local(p),yaw-region.origin.yaw,scale,dt);
  hunting.disturb=(a,p,kind)=>original.disturb(Object.getPrototypeOf(a),local(p),kind);
  return {agents,hunting,local};
}

export async function loadMerchant(T,{scene,renderer,region,signal,collisionReady,params,events,own,getSave,setSave,getAudio,questSession,modal,input,saveRoutines,readRoutines}) {
  const root=new T.Group();
  root.name='Merchant Citadel · detailed region';
  const io=createRegionIO(T,signal,events,root);
  const options=new URLSearchParams('cloud=none&qshadow=0&q3=1');
  for(const name of ['merchant-tone','footik']) if(params.has(name)) options.set(name,params.get(name));
  const generation=events.filter(e=>e.event==='load').length+1;
  events.push({event:'load',generation,ms:performance.now()});
  let api,wild,wrapped,audio,quest,disposed=false;
  async function dispose(){
    if(disposed)return;
    disposed=true;
    if(quest){
      saveRoutines(snapshotResidents(api.npcs.npcs));
      quest.dispose();
    }
    root.removeFromParent();
    audio?.dispose();
    if(wild && wrapped){
      wild.agents.forEach((a,i)=>a.worldId=wrapped.agents[i].worldId);
      setSave(wild.snapshotRegion());
    }
    wild?.disposeRegion();
    await io.idle();
    events.push({event:'dispose',generation,ms:performance.now(),...io.dispose()});
  }
  try {
    api=await buildEnvironment(T,{scene:root,renderer,params:options,io,say:()=>{}});
    api.T=T;
    api.renderer=renderer;
    api.sun=null;
    const localCamera=new T.PerspectiveCamera();
    api.camera=localCamera;
    const player={position:new T.Vector3()};
    api.character={root:player,movement:{grounded:false}};
    api.input=input;
    installTownLod(T,api,{params:options});
    api.skyQuay=await installSkyQuay(T,api,{params:options,io});
    api.townPaving=installTownPaving(T,api,{params:options});
    const isl=api.isl;
    const terrainHeight=(x,z)=>{
      const y=isl.terrainAt(x,-z);
      return y<=isl.NOSUP ? null : y;
    };
    const pavedHeight=(x,z)=>{
      const terrain=terrainHeight(x,z), y=api.heightAt(x,z);
      return terrain!==null && y>terrain+.009 ? y : null;
    };
    const allow=(x,z,margin)=>margin>.5 ? (isl.comfortable(x,z)?2.5:0) : (isl.walkable(x,z)?1.2:0);
    const base=surface('terrain',terrainHeight,allow,{underside:-94.41});
    const paving=surface('paving',pavedHeight,allow,{underside:y=>y-.25});
    const mapSolids=list=>normalizeSolids(list.map(o=>({...o,relativeTop:
      !Number.isFinite(o.minY) && (/^(FL_|flora|P3B:|path)/i.test(o.src??'') || o.group==='post')})),
      (x,z)=>terrainHeight(x,z));
    const boxes=mapSolids(api.walkObs), cameraBoxes=mapSolids(api.camObs);
    const walkBoxes=boxes.slice();
    const detail={generation,api,surfaces:[base,paving],solids:()=>walkBoxes,
      cameraSolids:()=>cameraBoxes,get quest(){return quest;},snapshotResidents:()=>snapshotResidents(api.npcs.npcs),
      cliffs:['ISL_CLIFF','STACK_CLIFF','ISL_CRAG'].map(k=>isl.nodes[k]).filter(Boolean),dispose};
    const setLocal=(v,out)=>{
      const p=region.transform.local(v.x,v.z);
      out.set(p.x,v.y-region.origin.y,p.z);
    };
    const yaw=new T.Object3D(),forward=new T.Object3D();
    forward.rotation.y=region.origin.yaw;
    quest=await attachMerchantRpg(T,api,{io,signal,options,session:questSession,modal});
    restoreResidents(api.npcs,readRoutines(),api.heightAt);
    root.updateMatrixWorld(true);
    yaw.rotation.y=-region.origin.yaw;
    detail.tick=(dt,time,camera,position,mounted,gain,onFoot)=>{
      setLocal(camera.position,localCamera.position);
      localCamera.quaternion.copy(yaw.quaternion).multiply(camera.quaternion);
      localCamera.projectionMatrix.copy(camera.projectionMatrix);
      localCamera.updateMatrixWorld();
      setLocal(position,player.position);
      api.character.movement.grounded=onFoot;
      quest.update(time,onFoot);
      walkBoxes.length=boxes.length;
      if(wrapped) wild.update(dt,player.position,localCamera.position,mounted);
      isl.tick(time,localCamera);
      for(const n of api.npcs.npcs) {
        if(n.obs.x<1e5 && n.tier<2) walkBoxes.push({
          ...n.obs,minY:n.pos.y-.05,h:n.pos.y+n.obs.h,
        });
      }
      if(onFoot && quest.cameraHeld) {
        api.follow.update();
        const p=region.transform.world(localCamera.position.x,localCamera.position.y,localCamera.position.z);
        camera.position.set(p.x,p.y,p.z);
        camera.quaternion.copy(forward.quaternion).multiply(localCamera.quaternion);
        camera.updateMatrixWorld();
      }
      if(audio && gain>.03 && getAudio() && !audio.state.started) audio.start();
    };
    signal.throwIfAborted();
    root.position.set(region.origin.x,region.origin.y,region.origin.z);
    root.rotation.y=region.origin.yaw;
    scene.add(root);
    root.updateMatrixWorld(true);
    if(!collisionReady(detail))return;
    events.push({event:'collision-published',generation,ms:performance.now()});
    detail.firstDraw=()=>events.push({event:'visible-draw',generation,ms:performance.now()});
    root.traverse(o=>{
      if(o.isMesh){
        o.onAfterRender=()=>{detail.firstDraw?.(); detail.firstDraw=null;};
      }
    });
    if(isl.paths?.town.tex.value)io.own(isl.paths.town.tex.value);
    if(isl.flora) try {
      wild=await createWildlife(T,{scene:root,isl,heightAt:api.heightAt,blockedFn:isl.collision.blocked,
        obstaclesRef:()=>api.walkObs,flora:isl.flora,params:options,predators:true,io});
      signal.throwIfAborted();
      wrapped=worldFauna(T,wild,region);
      api.wild=wild;
      installGait(T,wild,{params:options,heightAt:api.heightAt});
      installFootLock(T,api,{params:options});
      own(region.id,wrapped);
      wild.agents.forEach((a,i)=>a.worldId=wrapped.agents[i].worldId);
      detail.snapshotWildlife=()=>wild.snapshotRegion();
      if(getSave()) wild.restoreRegion(getSave(),performance.now());
    } catch(error) {
      if(signal.aborted)throw error;
      events.push({event:'wildlife-error',reason:error.message,ms:performance.now()});
    }
    audio=installAmbientAudio(api,{params:options});
    if(audio) audio.regionGain=()=>getAudio();
    detail.audio=audio;
    events.push({event:'gameplay-dependencies-ready',generation,ms:performance.now()});
  } catch(error) {
    await dispose();
    throw error;
  }
}

function snapshotResidents(npcs) {
  return Object.fromEntries(npcs.map(n => [n.spec.id, {
    x:n.pos.x,z:n.pos.z,yaw:n.yaw,step:n.step,from:n.from,leg:n.leg,
    mode:n.mode,timer:n.timer,line:n.line,
  }]));
}

function restoreResidents(pop, state, heightAt) {
  for(const n of pop.npcs) {
    const r=state?.[n.spec.id];
    const step=i=>Number.isInteger(i)&&i>=0&&i<n.steps.length;
    if(!r || ![r.x,r.z,r.yaw,r.timer].every(Number.isFinite) ||
       Math.abs(r.x)>250 || Math.abs(r.z)>250 || !step(r.step) ||
       (r.from!=null&&!step(r.from)) || !['walk','act'].includes(r.mode) ||
       !Number.isInteger(r.leg)||r.leg<0||r.leg>=n.legs[r.from??r.step].length) continue;
    const y=heightAt(r.x,r.z);
    if(!Number.isFinite(y)||y< -15) continue;
    Object.assign(n,{step:r.step,from:r.from,leg:r.leg,mode:r.mode,
      yaw:r.yaw,wantYaw:r.yaw,timer:Math.min(300,Math.max(0,r.timer)),
      line:Number.isInteger(r.line)&&r.line>=0?r.line:0});
    n.pos.set(r.x,y,r.z);
    n.root.position.copy(n.pos);
    n.root.rotation.y=n.yaw;
    const st=n.steps[n.step];
    pop.play(n,n.mode==='walk'?(st.walk||n.spec.walk||'Walk_Loop'):(st.clip||'Idle_Loop'),0);
  }
}
