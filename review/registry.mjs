const queryable = new Set(['collision-ready', 'gameplay-ready']);
const overlaps = (a, b) => ['x', 'y', 'z'].every(k => a.min[k] <= b.max[k] && b.min[k] <= a.max[k]);
export const queryBox = (x, y, z, r, low = y-r, high = y+r) =>
  ({min:{x:x-r,y:low,z:z-r}, max:{x:x+r,y:high,z:z+r}});
const pointWithin = (p, b) => ['x','y','z'].every(k => p[k] >= b.min[k] && p[k] <= b.max[k]);

export function terrainTransform({x, y, z, yaw = 0}) {
  const c=Math.cos(yaw), s=Math.sin(yaw);
  return {
    world(u, h, v) { return {x:x+c*u+s*v, y:y+h, z:z-s*u+c*v}; },
    local(wx, wz) { return {x:c*(wx-x)-s*(wz-z), z:s*(wx-x)+c*(wz-z)}; },
    normal(n) { return {x:c*n.x+s*n.z,y:n.y,z:-s*n.x+c*n.z}; },
    solid(solid) {
      const p=this.world(solid.x,solid.h,solid.z), a=solid.oriented ?? {...solid,rotation:0};
      const rotation=a.rotation+yaw, dx=Math.abs(Math.cos(rotation)), dz=Math.abs(Math.sin(rotation));
      return {...solid,...p,h:p.y,minY:y+solid.minY,w:a.w*dx+a.d*dz,d:a.w*dz+a.d*dx,
        oriented:{rotation,w:a.w,d:a.d}};
    }
  };
}

export function createRegionRegistry({clock=()=>performance.now()}={}) {
  const regions=new Map(), identities=new Map(), events=[];
  function phase(r, state, reason) {
    r.state=state;
    events.push({region:r.id,state,ms:clock(),reason});
  }
  function register(spec) {
    if (regions.has(spec.id)) throw Error('Region already registered: '+spec.id);
    const region={...spec, transform:terrainTransform(spec.origin), pins:new Set(), detail:null, job:null, error:null};
    regions.set(spec.id,region);
    phase(region, spec.resident ? 'gameplay-ready' : 'unloaded');
    if (spec.resident) region.detail=spec.resident;
    return region;
  }
  function proxyReady(id) {
    const r=regions.get(id);
    if (r?.state==='unloaded') phase(r,'proxy-ready');
  }
  function load(id, loader) {
    const r=regions.get(id);
    if (!r) throw Error('Unknown region: '+id);
    if (r.job) return r.job.promise;
    if (r.state==='gameplay-ready') return Promise.resolve(true);
    const job={controller:new AbortController()};
    r.job=job;
    r.error=null;
    phase(r,'loading');
    const ready = detail => {
      if (r.job!==job) {detail.dispose?.();return false;}
      if (r.detail) throw Error('Collision already published');
      r.detail=detail;
      phase(r,'collision-ready');
      return true;
    };
    job.promise=Promise.resolve().then(()=>loader({signal:job.controller.signal, collisionReady:ready, region:r}))
      .then(()=>{
        if (r.job!==job) return false;
        if (!r.detail) throw Error('Gameplay requires published terrain and collision');
        phase(r,'gameplay-ready');
        r.job=null;
        return true;
      }).catch(error=>{
        if (r.job!==job) return false;
        r.job=null;
        r.detail?.dispose?.();
        r.detail=null;
        r.error=error.message;
        phase(r,'failed',r.error);
        return false;
      });
    return job.promise;
  }
  function unload(id) {
    const r=regions.get(id);
    if (!r || r.resident || r.pins.size || r.state==='unloaded' || r.state==='proxy-ready') return false;
    phase(r,'unloading');
    const job=r.job;
    r.job=null;
    job?.controller.abort();
    r.detail?.dispose?.();
    r.detail=null;
    phase(r,'unloaded');
    return true;
  }
  function remove(id) {
    const r=regions.get(id);
    if (!r || r.pins.size || r.resident) return false;
    unload(id);
    r.disposeProxy?.();
    regions.delete(id);
    return true;
  }
  function pin(id, reason) {
    const r=regions.get(id);
    if (!r || !queryable.has(r.state)) return null;
    const token={reason};
    r.pins.add(token);
    return ()=>r.pins.delete(token);
  }
  function identity(id, actor) {
    if (identities.has(id) && identities.get(id)!==actor) throw Error('Duplicate world actor: '+id);
    identities.set(id,actor);
    return actor;
  }
  function surfacesNear(x,z,{min=-Infinity,max=Infinity,margin=0,landing=false}={}) {
    const results=[];
    for (const r of regions.values()) {
      const b=r.bounds;
      if (!queryable.has(r.state) || (landing && r.state!=='gameplay-ready') ||
          x<b.min.x || x>b.max.x || z<b.min.z || z>b.max.z || min>b.max.y || max<b.min.y) continue;
      const local=r.transform.local(x,z);
      for (const surface of r.detail.surfaces) {
        const row=surface.sample(local.x,local.z,margin);
        if (!row || (landing && (!row.groundSupport || row.landingEligible===false))) continue;
        const p=r.transform.world(local.x,row.y,local.z);
        if (p.y<min || p.y>max) continue;
        results.push({...row,...p,normal:r.transform.normal(row.normal ?? {x:0,y:1,z:0}),
          regionId:r.id,surfaceId:r.id+'/'+surface.id,underside:row.underside==null?b.min.y:r.origin.y+row.underside});
      }
    }
    return results.sort((a,b)=>b.y-a.y || a.surfaceId.localeCompare(b.surfaceId));
  }
  // World-space copies of region-local solids are cached per source object: transforming (and allocating) every solid of a region on every
  // query cost ~1-2 ms per frame, because collision sub-steps, the camera and the safety checks query several times per frame. A cached copy is
  // reused while the source box's numbers are unchanged; boxes rebuilt every frame (townsfolk) are simply transformed again, as before.
  const worldSolids=new WeakMap();
  const sameSource=(e,o)=>e.x===o.x&&e.z===o.z&&e.h===o.h&&e.w===o.w&&e.d===o.d&&e.minY===o.minY&&e.cameraOnly===o.cameraOnly&&
    e.oriented===o.oriented&&(!o.oriented||(e.rot===o.oriented.rotation&&e.ow===o.oriented.w&&e.od===o.oriented.d));
  function worldSolid(r,o) {
    if (o.worldSpace) {
      const a=o.oriented;
      return {world:o,dx:a?(Math.abs(Math.cos(a.rotation))*a.w+Math.abs(Math.sin(a.rotation))*a.d)/2:o.w/2,
        dz:a?(Math.abs(Math.sin(a.rotation))*a.w+Math.abs(Math.cos(a.rotation))*a.d)/2:o.d/2};
    }
    let e=worldSolids.get(o);
    if (e && e.region===r && sameSource(e,o)) return e;
    const w=r.transform.solid(o), a=w.oriented;
    e={region:r,x:o.x,z:o.z,h:o.h,w:o.w,d:o.d,minY:o.minY,cameraOnly:o.cameraOnly,oriented:o.oriented,
      rot:o.oriented?.rotation,ow:o.oriented?.w,od:o.oriented?.d,world:w,
      dx:a?(Math.abs(Math.cos(a.rotation))*a.w+Math.abs(Math.sin(a.rotation))*a.d)/2:w.w/2,
      dz:a?(Math.abs(Math.sin(a.rotation))*a.w+Math.abs(Math.cos(a.rotation))*a.d)/2:w.d/2};
    worldSolids.set(o,e);
    return e;
  }
  function solidsIn(bounds,{camera=false}={}) {
    const results=[];
    for (const r of regions.values()) {
      const b=r.bounds;
      if (!overlaps(bounds,b)) continue;
      if (!queryable.has(r.state)) {
        results.push({x:(b.min.x+b.max.x)/2,z:(b.min.z+b.max.z)/2,w:b.max.x-b.min.x,d:b.max.z-b.min.z,
          minY:b.min.y,h:b.max.y,group:'unloaded',src:r.id+' coarse blocker'});
        continue;
      }
      const boxes=(camera ? r.detail.cameraSolids : null) ?? r.detail.solids;
      for (const o of boxes?.() ?? []) {
        const e=worldSolid(r,o), w=e.world, dx=e.dx, dz=e.dz;
        if (w.x+dx>=bounds.min.x && w.x-dx<=bounds.max.x && w.z+dz>=bounds.min.z && w.z-dz<=bounds.max.z &&
            w.h>=bounds.min.y && (w.minY??b.min.y)<=bounds.max.y)results.push(w);
      }
    }
    return results;
  }
  function wildlifeNear(bounds) {
    const agents=[];
    for(const r of regions.values()) if(r.state==='gameplay-ready' && (r.pins.size || overlaps(bounds,r.bounds)))
      for(const a of r.detail.wildlife?.agents ?? []) if(pointWithin(a.pos,bounds) && a.root.visible && a.state !== 'RESPAWN_PENDING') agents.push(a);
    return agents;
  }
  function skyAt(p) {
    const known=[...regions.values()].find(r=>pointWithin(p,r.bounds) && !queryable.has(r.state));
    if(known)return {kind:'known-unloaded-terrain',regionId:known.id,bounds:known.bounds,state:known.state};
    const surface=surfacesNear(p.x,p.z,{min:p.y}).find(s=>p.y>=s.underside);
    return surface ? {kind:'loaded-terrain',regionId:surface.regionId,surfaceId:surface.surfaceId} : {kind:'open-sky'};
  }
  function soundAt(p) {
    const gains=[...regions.values()].filter(r=>r.state==='gameplay-ready' && r.sound)
      .map(r=>({regionId:r.id,...r.sound,gain:Math.max(0,1-distanceToBounds(p,r.bounds)/r.sound.fadeDistance)}));
    const total=Math.max(1,gains.reduce((sum,b)=>sum+b.gain,0));
    return gains.map(b=>({...b,gain:b.gain/total}));
  }
  return {regions,events,register,proxyReady,load,unload,remove,pin,identity,surfacesNear,solidsIn,wildlifeNear,skyAt,soundAt,
    cliffMeshes:bounds=>[...regions.values()].filter(r=>queryable.has(r.state)&&overlaps(bounds,r.bounds)).flatMap(r=>r.detail.cliffs ?? []),
    identityCount:()=>identities.size};
}

export function distanceToBounds(p,b) {
  return Math.hypot(Math.max(0,b.min.x-p.x,p.x-b.max.x),Math.max(0,b.min.z-p.z,p.z-b.max.z));
}

export function createResourcePool() {
  const entries=new Map();
  return {
    retain(key,create) {
      if (!entries.has(key)) entries.set(key,{resource:create(),refs:0});
      const entry=entries.get(key);
      entry.refs++;
      let held=true;
      return {value:entry.resource,release() {
        if (!held) return;
        held=false;
        if (--entry.refs===0) {entries.delete(key);entry.resource.dispose();}
      }};
    },
    counts:()=>Object.fromEntries([...entries].map(([key,e])=>[key,e.refs]))
  };
}
