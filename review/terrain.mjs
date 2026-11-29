export const TRANSIT = 'transit-kingdom';
export const MERCHANT = 'merchant-citadel';
export const layout = {
  [TRANSIT]: {origin:{x:0,y:0,z:0,yaw:0}, bounds:{min:{x:-99,y:-88,z:-101},max:{x:98,y:64,z:96}}},
  [MERCHANT]: {origin:{x:405,y:27,z:125,yaw:Math.PI/12}, bounds:{min:{x:283,y:-69,z:-44},max:{x:551,y:72,z:230}}},
};
export const limits = {min:{x:-190,y:-43,z:-195},max:{x:637,y:162,z:323}};

export function surface(id, heightAt, supported, {underside, landing=true}={}) {
  return {id, sample(x,z,margin) {
    const y = heightAt(x,z);
    if (!Number.isFinite(y)) return null;
    const h = (a,b) => {
      const value = heightAt(a,b);
      return Number.isFinite(value) ? value : y;
    };
    const dx = h(x-.3,z) - h(x+.3,z), dz = h(x,z-.3) - h(x,z+.3), length = Math.hypot(dx,.6,dz);
    const clearance = supported(x,z,margin);
    return {y, groundSupport: clearance > 0, edgeClearance:clearance, landingEligible:landing,
      underside:typeof underside === 'function' ? underside(y) : underside,
      normal:{x:dx/length,y:.6/length,z:dz/length}};
  }};
}

export function normalizeSolids(obstacles, heightAt) {
  return obstacles.filter(o=>[o.x,o.z,o.w,o.d,o.h].every(Number.isFinite))
    .map(o => {
      if (Number.isFinite(o.minY)) return o;
      const y=heightAt(o.x,o.z);
      // Legacy Merchant proxies without a lower plane store a height above local support.
      const minY=Number.isFinite(y) ? y-.12 : Math.min(-3,o.h-.1);
      return {...o,minY,h:Math.max(o.h,minY+.12,o.relativeTop ? minY+.12+o.h : o.h)};
    });
}
