export function createRegionIO(T,signal,events,root) {
  const loaded = new Set([root]), standalone=new Set(), pending=new Set();
  const resolve = part => {
    const questAsset = /^(data\/(?:rpg\/|npc-population\.json$)|models\/(?:npc\/|q3-balance\.glb$))/.test(part);
    return new URL((questAsset ? '../merchant-quest-assets/' : '../merchant-citadel-p2a/')+part,import.meta.url).href;
  };
  async function request(part) {
    const url=resolve(part), response=await fetch(url,{signal});
    if(!response.ok) throw Error(part+' HTTP '+response.status);
    return response;
  }
  const glb = part => {
    const task=(async()=>{
      const url=resolve(part), start=performance.now();
      events.push({event:'fetch-start', part, ms:start});
      const bytes=await (await request(part)).arrayBuffer();
      const transferred=performance.now();
      events.push({event:'transfer',part,ms:transferred,bytes:bytes.byteLength,elapsed:transferred-start});
      const gltf=await new T.GLTFLoader().parseAsync(bytes,url.slice(0,url.lastIndexOf('/')+1));
      loaded.add(gltf.scene);
      events.push({event:'decode',part,ms:performance.now(),elapsed:performance.now()-transferred});
      signal.throwIfAborted();
      return gltf;
    })();
    pending.add(task);
    task.then(()=>pending.delete(task),()=>pending.delete(task));
    return task;
  };
  function dispose() {
    root.removeFromParent();
    const set=new Set(standalone), textures=new Set();
    for(const graph of loaded) graph.traverse(o=>{
      if(o.isSkinnedMesh && o.skeleton?.boneTexture) textures.add(o.skeleton.boneTexture);
      if(o.isInstancedMesh) set.add(o);
      if(o.geometry)set.add(o.geometry);
      for(const mat of o.material?[].concat(o.material):[]){
        set.add(mat);
        for(const prop of Object.values(mat)) if(prop?.isTexture) textures.add(prop);
      }
    });
    for(const r of set)r.dispose();
    for(const texture of textures)texture.dispose();
    loaded.clear();standalone.clear();
    return {objects:set.size,textures:textures.size};
  }
  return {fetch:request,glb,dispose,own:r=>(standalone.add(r),r),
    idle:()=>Promise.allSettled([...pending])};
}
