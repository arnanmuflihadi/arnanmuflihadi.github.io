import * as T from '../../../../assets/js/vendor/three-atlas.module.js?v=16';

export const FIRE_RANGE = 12;
export const flameRadius = distance => .09 + .065 * distance;

function boxDistance(from, direction, limit, o, padding) {
  const rotation = o.oriented?.rotation || 0;
  const c = Math.cos(rotation), s = Math.sin(rotation);
  const x = from.x - o.x, z = from.z - o.z;
  const ox = x * c - z * s, oz = x * s + z * c;
  const dx = direction.x * c - direction.z * s, dz = direction.x * s + direction.z * c;
  const w = (o.oriented?.w ?? o.w) * .5 + padding, d = (o.oriented?.d ?? o.d) * .5 + padding;
  let enter = 0, exit = limit;
  for (const [p, v, lo, hi] of [[ox, dx, -w, w], [from.y, direction.y, (o.minY ?? -.2) - padding, o.h + padding], [oz, dz, -d, d]]) {
    if (Math.abs(v) < 1e-7) {
      if (p < lo || p > hi) return limit;
    } else {
      const a = (lo - p) / v, b = (hi - p) / v;
      enter = Math.max(enter, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
      if (enter > exit) return limit;
    }
  }
  return enter;
}

export function createFireCollision(world, space) {
  const direction = new T.Vector3(), end = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3();
  const rayDirection = new T.Vector3();
  const lowerContact = {kind: ''};
  const near = [];
  function obstacles(origin, range) {
    near.length = 0;
    const bounds={min:{x:origin.x-range,y:origin.y-range,z:origin.z-range},max:{x:origin.x+range,y:origin.y+range,z:origin.z+range}};
    for (const o of world.registry?.solidsIn(bounds) ?? world.obstacles) {
      if (world.fireBlocks && !world.fireBlocks(o)) continue;
      if (Math.abs(origin.x - o.x) <= range + o.w / 2 && Math.abs(origin.z - o.z) <= range + o.d / 2) near.push(o);
    }
  }
  const terrainAt=(x,y,z)=>world.registry ? world.registry.skyAt({x,y,z}).kind==='loaded-terrain' : y<space.heightAt(x,z);
  function ray(origin, dir, length, padding = 0, cliffs = false, contact) {
    let hit = length;
    let nearRim = false;
    if (contact) contact.kind = '';
    for (const o of near) {
      const d = boxDistance(origin, dir, hit, o, padding);
      if (d >= hit) continue;
      hit = d;
      if (contact) contact.kind = o.src || o.prop || o.group || 'solid';
    }
    // Bracket the first ground contact, including terrain rising into the ray.
    for (let d = 0; d <= hit + .25; d += .25) {
      const t = Math.min(hit, d);
      const x = origin.x + dir.x * t, z = origin.z + dir.z * t;
      if (cliffs && !nearRim && Math.round(t * 4) % 8 === 0 && !space.regionAt(x, z)) nearRim = true;
      if (terrainAt(x,origin.y+dir.y*t-padding,z)) {
        let lo = Math.max(0, t - .25), hi = t;
        for (let i = 0; i < 4; i++) {
          const m = (lo + hi) / 2;
          if (terrainAt(origin.x+dir.x*m,origin.y+dir.y*m-padding,origin.z+dir.z*m)) hi = m;
          else lo = m;
        }
        hit = hi;
        if (contact) contact.kind = 'terrain';
        break;
      }
      if (t === hit) break;
    }
    if (nearRim) {
      const distance = space.cliffDistance(origin, end.copy(origin).addScaledVector(dir, hit));
      if (distance < hit - .01) {
        if (contact) contact.kind = 'cliff';
        return distance;
      }
    }
    return hit;
  }
  return {
    stream(origin, forward, limits, contact, ground) {
      obstacles(origin, FIRE_RANGE + 1);
      right.set(forward.z, 0, -forward.x).normalize();
      up.crossVectors(forward, right).normalize();
      limits[0] = ray(origin, forward, FIRE_RANGE, .10, true, contact);
      if (ground) {
        ground.distance = contact?.kind === 'terrain' ? limits[0] : Infinity;
        ground.position.copy(origin).addScaledVector(forward, limits[0]);
      }
      // Four sample lanes bracket the expanding plume. Each lane retains its
      // own contact distance so a grazing edge doesn't cut the entire breath.
      for (let i = 1; i <= 4; i++) {
        const side = i <= 2 ? right : up;
        rayDirection.copy(forward).addScaledVector(side, i % 2 ? .065 : -.065).normalize();
        const lowest = i === 4 && ground;
        limits[i] = ray(origin, rayDirection, FIRE_RANGE, .13, Boolean(lowest), lowest ? lowerContact : undefined);
        if (lowest && lowerContact.kind === 'terrain' && limits[i] < Math.min(limits[0], ground.distance)) {
          ground.distance = limits[i];
          ground.position.copy(origin).addScaledVector(rayDirection, limits[i]);
        }
      }
    },
    visible(origin, target) {
      const length = direction.subVectors(target, origin).length();
      if (length < .03) return true;
      obstacles(origin, length + 1);
      return ray(origin, direction.multiplyScalar(1 / length), length, 0, true) >= length - .025;
    },
  };
}

function makeBatch(scene, capacity, smoke, name) {
  const geometry = new T.PlaneGeometry(2, 2);
  const transform = new T.Object3D().matrix, style = new T.Color();
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { smoke: {value: smoke} },
    vertexShader: `

      varying vec2 vCorner;
      varying vec3 vStyle;
      void main() {
        vec3 center = instanceMatrix[3].xyz;
        vec4 p = modelViewMatrix * vec4(center, 1.);
        vec3 line = (viewMatrix * vec4(instanceMatrix[2].xyz, 0.)).xyz;
        vec2 facing = normalize(line.xy + vec2(.0001, 0.));
        vec2 side = vec2(facing.y, -facing.x);
        p.xy += position.x * side * instanceMatrix[0].x + position.y * facing * instanceMatrix[1].y;
        vCorner = position.xy;
        vStyle = vec3(instanceColor.r, instanceColor.g, center.x + center.y * 1.6);
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      varying vec2 vCorner;
      varying vec3 vStyle;
      uniform bool smoke;
      void main() {
        vec2 edge = vCorner;
        float wave = sin(edge.y * 5.5 + vStyle.z * 3.);
        if (!smoke) {
          edge.x = (edge.x + .18 * wave * (.42 + .45 * edge.y)) * (1. + .48 * edge.y);
          edge.y += .09 * sin(edge.x * 8. + vStyle.z);
        }
        float r = length(edge);
        if (!smoke) r += .085 * sin(edge.y*11. + vStyle.z*4. + 2.*sin(edge.x*6.)) * smoothstep(.20,.85,r);
        float a = (1. - smoothstep(.15, 1., r)) * vStyle.x;
        if (a < .008) discard;
        vec3 outer = vec3(.94,.105,.012), mid = vec3(1.,.43,.025), inner = vec3(1.,.94,.65);
        vec3 fire = mix(outer, mid, (1. - smoothstep(.26,.97,r)) * vStyle.y);
        fire = mix(fire, inner, (1. - smoothstep(.12,.66,r)) * vStyle.y);
        vec3 rgb = smoke ? mix(vec3(.16,.13,.12), vec3(.34,.31,.28), a) : fire;
        gl_FragColor = vec4(rgb, a);
        #include <colorspace_fragment>
      }
    `
  });
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.frustumCulled = false;
  // Allocate the same color attribute before idle compilation or the first
  // live particle would introduce a different shader variant.
  mesh.setColorAt(0, new T.Color(0,0,0));
  mesh.visible = false;
  mesh.renderOrder = smoke ? 3 : 4;
  mesh.name = name || (smoke ? 'Dragon breath smoke' : 'Dragon flame and embers');
  scene.add(mesh);
  return {
    count: 0,
    add(p, radius, stretch, opacity, heat, axis) {
      if (this.count === capacity || opacity <= .005) return;
      transform.makeScale(radius, radius * stretch, 1).setPosition(p);
      transform.elements[8] = axis?.x || 0;
      transform.elements[9] = axis?.y ?? 1;
      transform.elements[10] = axis?.z || 0;
      mesh.setMatrixAt(this.count, transform);
      mesh.setColorAt(this.count++, style.setRGB(opacity, heat, 0));
    },
    draw(direction) {
      mesh.visible = this.count > 0;
      if (mesh.visible) {
        mesh.count = this.count;
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;

      }
      this.count = 0;
    },
    dispose() {mesh.removeFromParent(); mesh.dispose(); geometry.dispose(); material.dispose();},
  };
}

function createScorchMarks(scene, space) {
  const capacity = 14, grid = 5, vertices = grid * grid;
  const geometry = new T.BufferGeometry();
  const position = new T.Float32BufferAttribute(capacity * vertices * 3, 3);
  const uv = new T.Float32BufferAttribute(capacity * vertices * 2, 2);
  const life = new T.Float32BufferAttribute(capacity * vertices, 1);
  const indices = [];
  for (let slot = 0; slot < capacity; slot++) {
    const base = slot * vertices;
    for (let z = 0; z < grid; z++) for (let x = 0; x < grid; x++) {
      const vertex = base + z * grid + x;
      uv.setXY(vertex, x / (grid - 1) * 2 - 1, z / (grid - 1) * 2 - 1);
      if (x < grid - 1 && z < grid - 1) {
        indices.push(vertex, vertex + 1, vertex + grid, vertex + 1, vertex + grid + 1, vertex + grid);
      }
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', position);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('life', life);
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: `
      attribute float life;
      varying vec2 vScorchUV;
      varying float age;
      void main() {
        vScorchUV = uv;
        age = life;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 vScorchUV;
      varying float age;
      void main() {
        float grain = sin(vScorchUV.x * 36. + vScorchUV.y * 71.) * sin(vScorchUV.x * 63. - vScorchUV.y * 48.);
        float r = length(vScorchUV * vec2(.93,1.05)) + .08 * sin(vScorchUV.x*5.+vScorchUV.y*4.) + .08 * grain + .07 * sin(vScorchUV.x * 15. - vScorchUV.y * 23.);
        float alpha = (1. - smoothstep(.27, .99, r)) * min(1., age / 4.) * .84;
        if (alpha < .015) discard;
        float glow = smoothstep(14.5, 18., age) * smoothstep(.72, 1., grain) * (1. - r * .7);
        gl_FragColor = vec4(mix(vec3(.025,.015,.009), vec3(.96,.25,.027), glow), alpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Dragon ground scorch';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 1;
  scene.add(mesh);
  const marks = Array.from({length: capacity}, (_, i) => ({base: i * vertices, center: new T.Vector3(), life: 0, angle: 0}));
  function stamp(point, heading, radius) {
    const existing = marks.find(m => m.life > 0 && Math.hypot(m.center.x - point.x, m.center.z - point.z) < radius * .8);
    if (existing) {existing.life = 18; return;}
    const {x, z} = point;
    const y = space.heightAt(x, z), region = space.regionAt(x, z);
    if (!region || Math.abs(y - point.y) > .4) return;
    const mark = marks.reduce((oldest, m) => m.life < oldest.life ? m : oldest);
    const c = Math.cos(heading), s = Math.sin(heading);
    // Shrink at a rim or abrupt step instead of draping the mark over it.
    for (const scale of [radius, radius * .55]) {
      const samples = [];
      for (let i = 0; i < vertices; i++) {
        const u = uv.getX(mark.base + i) * scale, v = uv.getY(mark.base + i) * scale * .69;
        const sx = x + u * s + v * c, sz = z + u * c - v * s;
        const sy = space.heightAt(sx, sz);
        if (space.regionAt(sx, sz) !== region || Math.abs(sy - y) > .55) break;
        samples.push([sx, sy + .022, sz]);
      }
      if (samples.length < vertices) continue;
      samples.forEach(([sx, sy, sz], i) => position.setXYZ(mark.base + i, sx, sy, sz));
      position.needsUpdate = true;
      mark.center.set(x, y, z);
      mark.angle = heading;
      mark.life = 18;
      break;
    }
  }
  function update(dt, drawFire) {
    let active = 0;
    const wasVisible = mesh.visible;
    for (const mark of marks) {
      if (mark.life <= 0) continue;
      mark.life = Math.max(0, mark.life - dt);
      life.array.fill(mark.life, mark.base, mark.base + vertices);
      if (mark.life > 0) active++;
      if (mark.life > 14) drawFire(mark);
    }
    mesh.visible = active > 0;
    if (wasVisible || mesh.visible) life.needsUpdate = true;
    return active;
  }
  return {stamp, update, dispose() {mesh.removeFromParent(); geometry.dispose(); material.dispose();}};
}

// A bounded history represents the same moving stream for rendering and heat tests.
export function createBreathTrail() {
  const speed = 43, history = Array.from({length: 128}, () => ({
    time: -Infinity, origin: new T.Vector3(), direction: new T.Vector3(), limits: new Float32Array(5), active: false,
  }));
  let current = -1, clock = 0, lastWrite = -Infinity;
  function record(dt, mouth, aim, lanes, active) {
    clock += dt;
    // Cap samples at 240 Hz so history always covers the full 12 m stream.
    if (clock - lastWrite >= 1 / 240 || current < 0 || history[current].active !== active) {
      current = (current + 1) % history.length;
      lastWrite = clock;
    }
    const frame = history[current];
    frame.time = clock;
    frame.origin.copy(mouth); frame.direction.copy(aim); frame.limits.set(lanes); frame.active = active;
  }
  function sample(distance, origin, aim, lanes) {
    if (current < 0) return false;
    const time = clock - distance / speed;
    let later = history[current];
    for (let n = 0; n < history.length; n++) {
      const entry = history[(current - n + history.length) % history.length];
      if (!Number.isFinite(entry.time)) return false;
      if (entry.time <= time) {
        if (!entry.active) return false;
        const f = later.time > entry.time ? (time - entry.time) / (later.time - entry.time) : 0;
        origin.lerpVectors(entry.origin, later.origin, f);
        aim.lerpVectors(entry.direction, later.direction, f).normalize();
        for (let i = 0; i < 5; i++) lanes[i] = Math.min(entry.limits[i], later.active ? later.limits[i] : entry.limits[i]);
        return true;
      }
      later = entry;
    }
    return false;
  }
  return {record, sample};
}

export function createDragonFire(scene, reduced, space, trail) {
  const flames = makeBatch(scene, 128, false), smoke = makeBatch(scene, 36, true);
  const burning = makeBatch(scene, 90, false, 'Dragon surface and animal flames');
  const scorches = createScorchMarks(scene, space), animals = new Map();
  const right = new T.Vector3(), up = new T.Vector3(), sample = new T.Vector3();
  const smokeAxis = new T.Vector3(.25, 1, 0);
  const embers = Array.from({length: 34}, () => ({position: new T.Vector3(), velocity: new T.Vector3(), age: 2}));
  const puffs = Array.from({length: 24}, () => ({position: new T.Vector3(), velocity: new T.Vector3(), age: 2}));
  const particles = Array.from({length: 64}, (_, i) => {
    const q = i * 2.399963;
    return {x: Math.cos(q), y: Math.sin(q), spread: .22 + ((i * 137) % 41) / 53, offset: (i * .61803399) % 1};
  });
  let time = 0, emberIndex = 0, smokeIndex = 0, nextImpact = 0, nextSmoke = 0, nextGround = 0, extent = 0, tailFade = 0, seed = 19;
  let activeMarks = 0;
  const random = () => {seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296;};
  function emit(p, direction, range, pool, index, lift, speed) {
    const bit = pool[index % pool.length];
    bit.position.copy(p).addScaledVector(direction, range);
    bit.velocity.set((random() - .5) * speed, lift + random() * speed * .75, (random() - .5) * speed);
    bit.age = 0;
  }
  function fireTufts(center, heading, width, height, fade, phase, lowMotion) {
    const count = lowMotion ? 3 : 6;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.399963 + heading;
      const rise = (time * (lowMotion ? 1.1 : 2.3) + i * .618 + phase) % 1;
      const radius = width * (.25 + (i % 3) * .14);
      sample.copy(center);
      sample.x += Math.sin(angle) * radius;
      sample.z += Math.cos(angle) * radius;
      sample.y += height * (.14 + rise);
      burning.add(sample, height * (.24 + .19 * rise), 1.55, fade * (.85 - rise * .64), 1 - .37 * rise);
      if (i === 1 && !lowMotion) {
        sample.y += height * .65;
        smoke.add(sample, height * (.50 + rise * .40), 1.25, fade * rise * .32, 0);
      }
    }
  }
  let lastEmission = -Infinity;
  const emittedOrigin = new T.Vector3(), emittedAxis = new T.Vector3(), emittedLimits = new Float32Array(5);
  const animalBase = new T.Vector3();
  function update(dt, origin, direction, limits, firing, contact) {
    time += dt;
    const limit = limits[0], lowMotion = reduced();
    const count = lowMotion ? 34 : particles.length;
    if (firing) {
      extent = Math.min(1, extent + dt * 4.4);
      tailFade = 1;
    } else {
      tailFade = Math.max(0, tailFade - dt * 5.8);
      if (!tailFade) extent = 0;
    }
    if (firing || tailFade > 0 || time - lastEmission < .3) {
      if (firing) lastEmission = time;
      for (let i = 0; i < count; i++) {
        const bit = particles[i];
        const t = (i + ((time * 43 / FIRE_RANGE * count) % 1)) / count;
        const distance = t * FIRE_RANGE;
        if (!trail.sample(distance, emittedOrigin, emittedAxis, emittedLimits)) continue;
        const end = Math.min(emittedLimits[0], emittedLimits[bit.x > 0 ? 1 : 2], emittedLimits[bit.y > 0 ? 3 : 4]);
        if (distance >= end) continue;
        right.set(emittedAxis.z, 0, -emittedAxis.x).normalize();
        up.crossVectors(emittedAxis, right).normalize();
        const width = flameRadius(distance);
        const curl = Math.sin(distance * 1.4 - time * 8) * .15;
        sample.copy(emittedOrigin).addScaledVector(emittedAxis, distance)
          .addScaledVector(right, width * (.64 * bit.x * bit.spread + curl))
          .addScaledVector(up, width * (.68 * bit.y * bit.spread + t * .13));
        if (i < count * .46 && i % 2 === 0) {
          sample.copy(emittedOrigin).addScaledVector(emittedAxis, distance).addScaledVector(up, width * curl);
          flames.add(sample, Math.min(width * .5, (end - distance) * .36), 3.4, .94 - t, 1, emittedAxis);
          sample.addScaledVector(right, width * bit.x * .42);
        }
        const radius = Math.min(width * (.70 + .22 * bit.offset), (end - distance) * .48);
        flames.add(sample, radius, 1.8 + .7 * bit.offset,
          (.86 - .48 * t) * Math.min(1, (1 - t) * 12), 1 - t * .65, emittedAxis);
      }
    }
    if (firing && extent > .75) {
      if (!lowMotion && limit < FIRE_RANGE - .2 && time > nextImpact) {
        nextImpact = time + .073;
        for (let i = 0; i < 4; i++) emit(origin, direction, Math.max(0, limit - .20), embers, emberIndex++, .7, 2.7);
      }
      if (!lowMotion && limit > .45 && time > nextSmoke) {
        nextSmoke = time + .085;
        emit(origin, direction, limit * (.78 + random() * .13), puffs, smokeIndex++, .38, .9);
      }
    }
    for (const ember of embers) if ((ember.age += dt) < .48) {
      ember.position.addScaledVector(ember.velocity, dt);
      ember.velocity.y -= dt * 3;
      flames.add(ember.position, .055, 1.8, .80 * (1 - ember.age / .48), .84);
    }
    for (const puff of puffs) if ((puff.age += dt) < .85) {
      puff.position.addScaledVector(puff.velocity, dt);
      smoke.add(puff.position, .35 + puff.age * .75, 1.25, .31 * (1 - puff.age / .85), 0);
    }
    if (firing && time >= nextGround && contact.distance <= FIRE_RANGE * extent) {
      nextGround = time + .15;
      scorches.stamp(contact.position, Math.atan2(direction.x, direction.z), .78 + contact.distance * .045);
    }
    for (const [animal, effect] of animals) {
      const fallen = animal.state === 'DYING' || animal.state === 'DEAD';
      effect.life -= dt;
      if (effect.life <= 0 || !animal.root.visible || animal.state === 'CAPTURED' || (effect.fatal && !fallen)) {
        animals.delete(animal);
        continue;
      }
      const size = T.MathUtils.clamp(animal.preyHeight, .26, 1.7);
      const crouch = fallen ? Math.max(.36, 1 - (animal.fall?.progress || 0) * .64) : 1;
      animalBase.copy(animal.pos).y += size * (.56 * crouch);
      fireTufts(animalBase, animal.yaw, size * 1.23, .32 + size * .62,
        Math.min(1, effect.life * 1.45), animal.phase, lowMotion);
    }
    activeMarks = scorches.update(dt, mark => {
      fireTufts(mark.center, mark.angle, 1.48, .65, Math.min(1, (mark.life - 14) * .38), 0, lowMotion);
    });
    smoke.draw(smokeAxis);
    flames.draw(direction);
    burning.draw(smokeAxis);
  }
  return {update, ignite(animal, fatal = false) {animals.set(animal, {life: fatal ? 3.4 : .82, fatal});},
    get activeMarks() {return activeMarks;}, get burningAnimals() {return animals.size;},
    dispose() {flames.dispose(); smoke.dispose(); burning.dispose(); scorches.dispose(); animals.clear();}};
}
