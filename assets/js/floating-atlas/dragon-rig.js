import * as T from '../vendor/three-atlas.module.js?v=16';

const clamp = T.MathUtils.clamp;
const smooth = t => T.MathUtils.smoothstep(t, 0, 1);

export function prepareDragonSkin(mesh) {
  const {position, skinIndex, skinWeight} = mesh.geometry.attributes;
  const bones = mesh.skeleton.bones.map(b => b.name);
  const markings = new Float32Array(position.count * 3);
  const paws = new Map();
  const point = new T.Vector3();
  mesh.updateWorldMatrix(true, false);
  for (let i = 0; i < position.count; i++) {
    let dominant = 0, bone = '';
    for (let j = 0; j < 4; j++) {
      const weight = skinWeight.getComponent(i, j);
      const name = bones[skinIndex.getComponent(i, j)] || '';
      if (weight > dominant) { dominant = weight; bone = name; }
      if (name.startsWith('wing_feather')) markings[i * 3] += weight;
      if (/^(wing_|shoulder_)/.test(name)) markings[i * 3 + 1] += weight;
      if (/^horn_/.test(name)) markings[i * 3 + 2] += weight;
    }
    const paw = /^(front|back)_(?:ankle|foot|toes|toes_tip)_([lr])$/.exec(bone);
    if (!paw) continue;
    const key = paw[1] + paw[2];
    if (!paws.has(key)) paws.set(key, []);
    const y = mesh.localToWorld(mesh.getVertexPosition(i, point)).y;
    paws.get(key).push({i, y});
  }
  mesh.geometry.setAttribute('dragonMarkings', new T.Float32BufferAttribute(markings, 3));
  mesh.material.roughness = .81;
  mesh.material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 dragonMarkings; varying vec3 vDragonMarkings;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDragonMarkings = dragonMarkings;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDragonMarkings;')
      .replace('#include <map_fragment>', `
        #include <map_fragment>
        vec3 painted = diffuseColor.rgb;
        float blue = smoothstep(.008, .075, painted.b - max(painted.r, painted.g));
        float tone = sqrt(max(0., dot(painted, vec3(.24, .44, .32))));
        vec3 scales = mix(vec3(.018,.048,.042), vec3(.145,.282,.189), smoothstep(.07,.72,tone));
        vec3 leather = mix(vec3(.069,.035,.022),vec3(.46,.242,.105), smoothstep(.10,.84,tone));
        float membrane = smoothstep(.14,.82,vDragonMarkings.x + vDragonMarkings.y * .28);
        vec3 skin = mix(scales, leather, membrane);
        diffuseColor.rgb = mix(painted, skin, max(blue * .95, membrane * .88));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.50,.37,.20) * (.40 + tone), vDragonMarkings.z * .84);
      `);
  };
  mesh.material.customProgramCacheKey = () => 'atlas-dragon-jade-copper';
  const indices = [...paws.values()].map(group => group.sort((a, b) => a.y - b.y).slice(0, 6).map(p => p.i));
  return (heightAt, adjust) => {
    let minimum = Infinity, maximum = -Infinity;
    for (const group of indices) {
      let gap = Infinity;
      for (const i of group) {
        mesh.localToWorld(mesh.getVertexPosition(i, point));
        gap = Math.min(gap, point.y - heightAt(point.x, point.z) - adjust);
      }
      minimum = Math.min(minimum, gap);
      maximum = Math.max(maximum, gap);
    }
    return [minimum, maximum];
  };
}

export function createSaddle(body) {
  const root = new T.Group();
  root.name = 'Dragon saddle and rigging';
  body.add(root);
  const leather = new T.MeshStandardMaterial({color: '#583427', roughness: .86});
  const edge = new T.MeshStandardMaterial({color: '#c7a076', roughness: .81});
  const metal = new T.MeshStandardMaterial({color: '#ad8149', roughness: .48, metalness: .45});
  function add(geometry, material, x, y, z) {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  }
  const cushion = new T.SphereGeometry(1, 12, 6);
  add(cushion, edge, 0, -.115, 0).scale.set(.46, .075, .55);
  add(cushion, leather, 0, -.065, 0).scale.set(.40, .09, .47);
  add(cushion, leather, 0, .025, -.37).scale.set(.34, .13, .12);
  const loop = new T.TorusGeometry(.10, .019, 5, 10);
  const strap = new T.BoxGeometry(.038, .48, .064);
  const grip = new T.TorusGeometry(.117, .022, 5, 12);
  const contacts = [-1, 1].map(side => {
    const stirrup = add(loop, metal, side * .56, -.59, .14);
    stirrup.rotation.y = Math.PI / 2;
    stirrup.scale.y = 1.21;
    add(strap, leather, side * .46, -.34, .14).rotation.z = side * .39;
    const handle = add(grip, metal, side * .245, .14, .33);
    handle.rotation.y = Math.PI / 2;
    return {side, boot: new T.Vector3(side * .56, -.535, .12),
      hand: new T.Vector3(side * .245, .238, .32)};
  });
  return {root, contacts, dispose() {
    root.removeFromParent();
    for (const geometry of [cushion, loop, strap, grip]) geometry.dispose();
    for (const material of [leather, edge, metal]) material.dispose();
  }};
}

export function createRiderPose(explorer, saddle) {
  const {root, model} = explorer;
  const bone = name => model.getObjectByName(name.replace('.', ''));
  const hips = bone('Hips');
  const point = new T.Vector3(), pivot = new T.Vector3(), rotation = root.quaternion.clone();
  const axis = new T.Vector3(), from = new T.Vector3(), world = root.quaternion.clone();
  const facing = root.quaternion.clone();
  root.updateMatrixWorld(true);
  const pelvis = hips ? root.worldToLocal(hips.getWorldPosition(new T.Vector3())) : new T.Vector3(0, 1, 0);
  function chain(upper, lower, end, side, target, leg) {
    const a = bone(upper), b = bone(lower), c = bone(end);
    if (!a || !b || !c) return null;
    const a0 = a.quaternion.clone(), b0 = b.quaternion.clone();
    const aLength = a.getWorldPosition(point).distanceTo(b.getWorldPosition(pivot));
    const bLength = b.getWorldPosition(point).distanceTo(c.getWorldPosition(pivot));
    const pole = new T.Vector3(side * (leg ? .55 : .8), leg ? -.05 : -.7, leg ? 1 : -.16);
    // The weighted foot bones live under Root, separate from the shins.
    const ankle = leg ? b.worldToLocal(c.getWorldPosition(new T.Vector3())) : null;
    const footPosition = leg ? c.position.clone() : null;
    return {a, b, c, a0, b0, aLength, bLength, pole, target, ankle, footPosition};
  }
  const chains = saddle.contacts.flatMap(({side, hand, boot}) => {
    const s = side > 0 ? '.L' : '.R';
    return [chain('UpperArm'+s,'LowerArm'+s,'Wrist'+s,side,hand,false),
      chain('UpperLeg'+s,'LowerLeg'+s,'Foot'+s,side,boot,true)];
  }).filter(Boolean);
  const target = new T.Vector3(), shoulder = new T.Vector3(), elbow = new T.Vector3(), bend = new T.Vector3();
  function aim(joint, end, goal, original, weight) {
    joint.getWorldPosition(pivot);
    from.copy(end).sub(pivot).normalize();
    axis.subVectors(goal, pivot).normalize();
    rotation.setFromUnitVectors(from, axis).multiply(joint.getWorldQuaternion(world));
    rotation.premultiply(joint.parent.getWorldQuaternion(world).invert());
    joint.quaternion.slerpQuaternions(original, rotation, weight);
    joint.updateWorldMatrix(false, true);
  }
  return {pelvis, facing, restore() {
    for (const {c, footPosition} of chains) if (footPosition) c.position.copy(footPosition);
  }, apply(weight) {
    root.updateMatrixWorld(true);
    saddle.root.updateWorldMatrix(true, false);
    let error = 0;
    for (const {a,b,c,a0,b0,aLength,bLength,pole,target: offset,ankle,footPosition} of chains) {
      a.quaternion.copy(a0);
      b.quaternion.copy(b0);
      a.updateWorldMatrix(false, true);
      saddle.root.localToWorld(target.copy(offset));
      a.getWorldPosition(shoulder);
      axis.subVectors(target, shoulder);
      const length = clamp(axis.length(), .04, aLength + bLength - .002);
      axis.normalize();
      bend.copy(pole).applyQuaternion(root.quaternion);
      bend.addScaledVector(axis, -bend.dot(axis)).normalize();
      const projection = (aLength ** 2 - bLength ** 2 + length ** 2) / (2 * length);
      elbow.copy(shoulder).addScaledVector(axis, projection)
        .addScaledVector(bend, Math.sqrt(Math.max(0, aLength ** 2 - projection ** 2)));
      aim(a, b.getWorldPosition(point), elbow, a0, weight);
      if (ankle) {
        aim(b, b.localToWorld(point.copy(ankle)), target, b0, weight);
        c.position.copy(c.parent.worldToLocal(b.localToWorld(point.copy(ankle))));
        if (weight === 0) c.position.copy(footPosition);
        c.updateWorldMatrix(false, true);
      } else aim(b, c.getWorldPosition(point), target, b0, weight);
      if (weight === 1) error = Math.max(error, c.getWorldPosition(point).distanceTo(target));
    }
    return error;
  }};
}

export function mountProgress(elapsed, duration) {
  const t = clamp(elapsed / duration, 0, 1);
  return {t, travel: smooth((t - .16) / .84), pose: smooth((t - .26) / .74)};
}
