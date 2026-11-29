import * as T from '../../../../assets/js/vendor/three-atlas.module.js?v=16';

const clamp = T.MathUtils.clamp;
const smooth = t => T.MathUtils.smoothstep(t, 0, 1);

export function prepareDragonSkin(mesh) {
  const {position, skinIndex, skinWeight} = mesh.geometry.attributes;
  const bones = mesh.skeleton.bones.map(b => b.name);
  const paws = new Map();
  const point = new T.Vector3();
  mesh.updateWorldMatrix(true, false);
  for (let i = 0; i < position.count; i++) {
    let dominant = 0, bone = '';
    for (let j = 0; j < 4; j++) {
      const weight = skinWeight.getComponent(i, j);
      const name = bones[skinIndex.getComponent(i, j)] || '';
      if (weight > dominant) { dominant = weight; bone = name; }
    }
    const paw = /^(front|back)_(?:ankle|foot|toes|toes_tip)_([lr])$/.exec(bone);
    if (!paw) continue;
    const key = paw[1] + paw[2];
    if (!paws.has(key)) paws.set(key, []);
    const y = mesh.localToWorld(mesh.getVertexPosition(i, point)).y;
    paws.get(key).push({i, y});
  }
  // All pigment and membrane markings are baked into the same skinned material.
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
  // A woven saddle blanket extends past the cantle and binds the girth to the seat.
  const blanket = new T.MeshStandardMaterial({color: '#31514a', roughness: .93});
  add(cushion, blanket, 0, -.145, -.04).scale.set(.49, .09, .65);
  add(cushion, edge, 0, -.145, -.46).scale.set(.35, .073, .11);
  const loop = new T.TorusGeometry(.10, .019, 5, 10);
  const strap = new T.BoxGeometry(.054, .40, .075);
  const grip = new T.TorusGeometry(.117, .022, 5, 12);
  const contacts = [-1, 1].map(side => {
    const stirrup = add(loop, metal, side * .54, -.50, .24);
    stirrup.rotation.y = Math.PI / 2;
    stirrup.scale.y = 1.21;
    add(strap, leather, side * .46, -.28, .23).rotation.z = side * .39;
    const handle = add(grip, metal, side * .245, .14, .33);
    handle.rotation.y = Math.PI / 2;
    return {side, boot: new T.Vector3(side * .54, -.445, .22),
      hand: new T.Vector3(side * .245, .238, .32)};
  });
  const batches = new Map();
  for (const mesh of root.children) {
    const key = mesh.geometry.uuid + mesh.material.uuid;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(mesh);
  }
  const instances = [];
  for (const meshes of batches.values()) {
    if (meshes.length < 2) continue;
    const batch = new T.InstancedMesh(meshes[0].geometry, meshes[0].material, meshes.length);
    meshes.forEach((mesh, index) => {
      mesh.updateMatrix();
      batch.setMatrixAt(index, mesh.matrix);
      root.remove(mesh);
    });
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingSphere();
    instances.push(batch);
    root.add(batch);
  }
  return {root, contacts, dispose() {
    instances.forEach(batch => batch.dispose());
    root.removeFromParent();
    for (const geometry of [cushion, loop, strap, grip]) geometry.dispose();
    for (const material of [leather, edge, metal, blanket]) material.dispose();
  }};
}

export function createRiderPose(explorer, saddle) {
  const {root, model} = explorer;
  const map={Hips:'pelvis',UpperArm:'upperarm',LowerArm:'lowerarm',Wrist:'hand',UpperLeg:'thigh',LowerLeg:'calf',Foot:'foot'};
  const bone = name => {
    const [joint,side]=name.split('.');
    return model.getObjectByName(name.replace('.', ''))??model.getObjectByName(map[joint]+(side?'_'+side.toLowerCase():''));
  };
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
    const ankle = leg && c.parent!==b ? b.worldToLocal(c.getWorldPosition(new T.Vector3())) : null;
    const footPosition = ankle ? c.position.clone() : null;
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
    for (const {a, b, c, a0, b0, footPosition} of chains) {
      a.quaternion.copy(a0);
      b.quaternion.copy(b0);
      if (footPosition) c.position.copy(footPosition);
    }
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
