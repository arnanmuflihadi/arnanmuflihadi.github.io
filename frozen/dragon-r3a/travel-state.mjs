export function createTravelState(registry, questSave) {
  let lastSafe=null, visits=0, lastRegion;
  const quest=structuredClone(questSave);
  function settled(point) {
    const floors=registry.surfacesNear(point.x,point.z,{min:point.y-.5,max:point.y+.5,landing:true,margin:.35});
    const site=floors[0];
    if(!site)return false;
    if(lastRegion && lastRegion!==site.regionId)visits++;
    lastRegion=site.regionId;
    lastSafe={regionId:site.regionId,surfaceId:site.surfaceId,position:[point.x,site.y,point.z]};
    return true;
  }
  function snapshot(player,dragon,wildlife={}) {
    return {version:1,player:{...player,id:'explorer'},dragon:{...dragon,id:'jade-dragon'},
      safeDismount:structuredClone(lastSafe),visits,wildlife:structuredClone(wildlife),quest:structuredClone(quest)};
  }
  return {settled,snapshot,get lastSafe(){return structuredClone(lastSafe);},get visits(){return visits;},
    get quest(){return structuredClone(quest);}};
}
