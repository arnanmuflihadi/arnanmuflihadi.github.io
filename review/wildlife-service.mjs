import {queryBox} from './registry.mjs';

// The adapter routes mutation to the original island even while a carried
// animal's position lies outside that island's spatial bounds.
export function createRegionalWildlife(registry) {
  const owners=new WeakMap(), pins=new Map();
  let dragonPosition;
  function own(regionId,wild) {
    if(!wild?.hunting)return;
    const region=registry.regions.get(regionId);
    region.detail.wildlife=wild.hunting;
    wild.hunting.dragonPosition=dragonPosition;
    wild.agents.forEach((a,i)=>{
      a.worldId=regionId+'/'+a.sp+'/'+i;
      owners.set(a,{regionId,hunting:wild.hunting});
    });
  }
  function sources() {
    return [...registry.regions.values()].filter(r=>r.state==='gameplay-ready')
      .map(r=>r.detail?.wildlife).filter(Boolean);
  }
  const hunting={
    agentsNear:p=>registry.wildlifeNear(queryBox(p.x,p.y,p.z,34)),
    set dragonPosition(value) {
      dragonPosition=value;
      for(const h of sources())h.dragonPosition=value;
    },
    get dragonPosition(){return dragonPosition;},
    capture(a){
      const owner=owners.get(a);
      if(!owner||pins.has(a))return false;
      const release=registry.pin(owner.regionId,'captured:'+a.worldId);
      if(!release)return false;
      if(!owner.hunting.capture(a)){release();return false;}
      pins.set(a,release);
      return true;
    },
    respawnAll:()=>sources().reduce((n,h)=>n+h.respawnAll(),0)
  };
  for(const method of ['alive','eligible','capability','disturb','burn','hold','release','consume','finishGroundMeal']) {
    hunting[method]=(a,...args)=>{
      const owner=owners.get(a);
      const result=owner?.hunting[method](a,...args);
      if(method==='release'||(result&&['consume','finishGroundMeal'].includes(method))){
        pins.get(a)?.();pins.delete(a);
      }
      return result;
    };
  }
  return {own,hunting};
}
