// Only the asset study uses this wardrobe. The base armature and mixer stay live.
export const outfits = {
 SKY: {label:'Skybound Explorer', gear:/never_matches/},
 ARC: {label:'Arcane Wanderer', gear:/^ARC_(staff|crown)/},
 VAN: {label:'Citadel Vanguard', gear:/^VAN_(sword|shield)/},
};
export function createWardrobe(model, initial='SKY') {
 const parts = model.getObjectsByProperty('isMesh',true);
 let key=initial, showGear=true, showHead=true, riding=false;
 function apply() {
  const set = outfits[key], helmetVisible=key==='VAN' && showHead;
  for(const part of parts){
   if(part.name.startsWith('Hair_SimpleParted')){part.visible=!helmetVisible;continue;}
   if(!/^(SKY|ARC|VAN)_/.test(part.name))continue;
   if(part.name.startsWith('VAN_mounted_')){part.visible=key==='VAN'&&riding&&showGear;continue;}
   part.visible=part.name.startsWith(key+'_')
    && (showHead || !/open_helm|helmet_brow/.test(part.name))
    && (showGear && !riding || !set.gear.test(part.name));
  }
 }
 apply();
 return {get outfit(){return key}, setOutfit(value){if(!Object.hasOwn(outfits,value))throw Error('Unknown outfit');key=value;apply();},
  gear(on){showGear=on;apply();}, head(on){showHead=on;apply();}, mounted(on){riding=on;apply();}};
}
