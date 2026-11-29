// Merchant Citadel path network v2, round 2 (owner: "improve further"): the town's own paving (PAVING_cobble / PAVING_brick / PAVING_red, kit tiles) gets
// lived-in variation from the town ground map (docs/planning/merchant-citadel/paths/source/paths_v2.py -> data/town-ground-v2.*):
//   * breaks the 2 m tile repetition: broad tone patches + a small per-tile tone jitter
//   * dirt at the foot of every facade (distance to the building walls), fading out by 1.3 m
//   * worn, lighter stone along the street network's walking lines (primary streets most, service lanes least)
//   * moss in the quiet corners (near walls, away from traffic) and along the edge where the paving meets the meadow, with a darker edge band
// The paving materials are shared with building walls, so each PAVING mesh gets its own clone; walls are untouched. Off with ?paths=v1 (no town map) or ?townpave=0.
export function installTownPaving(T, P, { params } = {}) {
  const town = P.isl && P.isl.paths && P.isl.paths.town; if (!town || !town.tex.value || (params && params.get('townpave') === '0')) return null;
  const NOISE = P.isl.paths.glsl, report = { meshes: [], materials: 0 };
  const townPave = function townPave(shader) {
    shader.uniforms.uTownMap = town.tex; shader.uniforms.uTownSpec = town.spec; shader.uniforms.uTownSize = town.size;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'varying vec3 vTW;\n#include <common>').replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec4 tw = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  tw = instanceMatrix * tw;
#endif
  vTW = (modelMatrix * tw).xyz; }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', 'varying vec3 vTW;\nuniform sampler2D uTownMap;\nuniform vec4 uTownSpec;\nuniform vec2 uTownSize;\n' + NOISE + '\n#include <common>')
      .replace('#include <map_fragment>', `#include <map_fragment>
{ vec2 tuv = vec2(((vTW.x - uTownSpec.x)/uTownSpec.z + 0.5)/uTownSize.x, ((-vTW.z - uTownSpec.y)/uTownSpec.z + 0.5)/uTownSize.y);
  vec4 tq = texture2D(uTownMap, clamp(tuv, 0.0, 1.0)); float grime = tq.r, wear = tq.g, edgeb = tq.a;
  vec3 c = diffuseColor.rgb; float nM = vn(vTW.xz*0.33)*0.6 + vn(vTW.xz*1.1)*0.4;
  c *= (0.80 + 0.36*nM) * (0.93 + 0.14*h21(floor(vTW.xz*0.5)));                                     // tone patches + per-tile jitter
  float gr = grime*grime;                                                                             // concentrated at the wall foot (drip line, swept dust)
  c *= 1.0 - 0.55*gr*(0.6 + 0.4*vn(vTW.xz*2.3)) - 0.12*grime;
  c = mix(c, pow(vec3(0.30, 0.25, 0.18), vec3(2.2)) * (0.8 + 0.4*nM), 0.30*gr);                        // brown street dust in the corners
  c = mix(c, c*1.30 + vec3(0.018), wear*(0.45 + 0.40*vn(vTW.xz*2.8)));                               // worn, polished walking lines
  float moss = clamp((grime*0.75 + edgeb*0.95) * (1.0 - wear) * smoothstep(0.38, 0.78, vn(vTW.xz*1.7 + 3.0) + 0.18*vn(vTW.xz*7.0)), 0.0, 1.0);
  c = mix(c, pow(vec3(0.33, 0.42, 0.17), vec3(2.2)) * (0.75 + 0.5*nM), 0.70*moss);
  c *= 1.0 - 0.22*edgeb;
  diffuseColor.rgb = c; }`);
  };
  const clones = new Map();
  P.scene.traverse((o) => {
    if (!o.isMesh || !/^PAVING_/.test(o.name)) return;
    o.material = [].concat(o.material).map((m) => { if (!clones.has(m)) { const c = m.clone(); c.name = m.name; delete c.userData.p2aPatched; c.userData.extraCompile = townPave; clones.set(m, c); } return clones.get(m); });
    if (o.material.length === 1) o.material = o.material[0]; report.meshes.push(o.name + (o.isInstancedMesh ? ' (instanced ' + o.count + ')' : ''));
  });
  report.materials = clones.size; P.patchScene();
  return report;
}
