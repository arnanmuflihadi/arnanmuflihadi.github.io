import {createWardrobe} from './wardrobe.js';
import * as T from '/assets/js/vendor/three-atlas.module.js?v=16';

export async function installSignature(actor, outfit, combatVariant) {
 const loader=new T.GLTFLoader();
 const combatEnabled=combatVariant && (outfit==='VAN'||outfit==='ARC');
 const [character, motion]=await Promise.all([
  loader.loadAsync('/signature/signature.glb'),combatEnabled?null:loader.loadAsync('/signature/motion.glb')]);
 const model=character.scene,old=actor.model;
 const wardrobe=createWardrobe(model,outfit);
 actor.model=model;
 actor.wardrobe=wardrobe;
 old.visible=false;
 if(combatEnabled){
  const [{combatClips,createCombatMotion},native,donor]=await Promise.all([
   import('/combat/motion.mjs'),loader.loadAsync('/combat/native.glb'),
   {animations:[]},
  ]);
  fitModel(actor,model);
  const combat=createCombatMotion(T,model,combatClips(native.animations,donor.animations),outfit,combatVariant);
  combat.reset();
  actor.combat=combat;
  const update=actor.update,reset=actor.reset,dispose=actor.dispose;
  const dodgeInput={keys:new Set(),touch:new Set(),yaw:0};
  let dodgeDirection='w';
  actor.update=(dt,input,...rest)=>{
   const oldYaw=actor.root.rotation.y;
   const has=key=>input.keys.has(key)||input.touch.has(key);
   const direction=has('s')||has('arrowdown')?'Backward':has('a')||has('arrowleft')?'StrafeLeft':
    has('d')||has('arrowright')?'StrafeRight':'Forward';
   let locomotion=input;
   if(combat.state==='dodge'&&combatVariant!=='baseline'){
    if(combat.elapsed===0)dodgeDirection=has('s')?'s':has('a')?'a':has('d')?'d':'w';
    dodgeInput.keys.clear();
    if(combat.elapsed>.17&&combat.elapsed<.57){
     dodgeInput.keys.add(dodgeDirection);
     dodgeInput.keys.add('shift');
    }
    dodgeInput.yaw=input.yaw;
    locomotion=dodgeInput;
   }
   const motion=update(dt,locomotion,...rest);
   if(combat.facingLocked){
    const aim=input.yaw+Math.PI-oldYaw;
    actor.root.rotation.y=oldYaw+Math.atan2(Math.sin(aim),Math.cos(aim))*(1-Math.exp(-14*dt));
   }
   combat.step(dt,{...motion,direction,guard:has('k')});
   return motion;
  };
  actor.reset=()=>{reset();combat.reset();};
  actor.dispose=()=>{combat.dispose();model.removeFromParent();dispose();};
  return actor;
 }
 const mixer=new T.AnimationMixer(model);
 const actions=new Map(motion.animations.map(clip=>[clip.name,mixer.clipAction(clip)]));
 const idle=actions.get('Idle_Loop');
 idle.play();
 mixer.setTime(idle.getClip().duration*.22);
 fitModel(actor,model);
 let last=idle;
 const update=actor.update,reset=actor.reset,dispose=actor.dispose;
 actor.update=(dt,...rest)=>{
  const state=update(dt,...rest);
  const jump={takeoff:'Jump_Start',airborne:'Jump_Loop',landing:'Jump_Land'}[state.phase];
  const name=jump??(state.speed>3.2?'Jog_Fwd_Loop':state.speed>.12?'Walk_Loop':'Idle_Loop');
  const active=actions.get(name);
  if(active!==last){last.fadeOut(.14);active.reset().fadeIn(.14).play();last=active;}
  mixer.update(dt);
  return state;
 };
 actor.reset=()=>{reset();mixer.stopAllAction();last=idle.reset().play();mixer.update(0);};
 actor.dispose=()=>{mixer.stopAllAction();mixer.uncacheRoot(model);model.removeFromParent();dispose();};
 return actor;
}

function fitModel(actor,model){
 model.updateMatrixWorld(true);
 const floor=new T.Box3(),v=new T.Vector3();
 model.traverseVisible(o=>{
  if(!o.isSkinnedMesh)return;
  for(let i=0;i<o.geometry.attributes.position.count;i++){
   o.getVertexPosition(i,v).applyMatrix4(o.matrixWorld);floor.expandByPoint(v);
  }
  o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;
 });
 const height=floor.max.y-floor.min.y;
 model.scale.setScalar(1.8/height);
 model.position.y=-floor.min.y*model.scale.x;
 actor.root.add(model);actor.root.updateMatrixWorld(true);
}
