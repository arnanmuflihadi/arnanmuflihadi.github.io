export const key='arnan:dragon-r3b:preview:v2';

export function readSave(storage) {
  try {
    const state=JSON.parse(storage.getItem(key));
    const pose=p=>Array.isArray(p)&&p.length===3&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<1000);
    if(state?.version!==2||state.layout!=='option-b'||state.player?.id!=='explorer'||state.dragon?.id!=='jade-dragon'||
      !['transit-kingdom','merchant-citadel'].includes(state.safeDismount?.regionId)||
      typeof state.safeDismount.surfaceId!=='string'||!pose(state.safeDismount.position)||!pose(state.dragon.position)) return null;
    return state;
  } catch {return null;}
}
export function writeSave(storage,state) {
  try{storage.setItem(key,JSON.stringify({...state,version:2,layout:'option-b'}));return true;}catch{return false;}
}
