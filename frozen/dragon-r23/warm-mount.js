// Submit the town material variants first revealed by the mount camera while the player is approaching.
// Use the existing scene lights and renderer. Never delay initial display or wait for a compile on input.
export function prepareMountView(renderer, scene, camera, host) {
  if (!globalThis.requestIdleCallback || !renderer.extensions.has('KHR_parallel_shader_compile')) return;
  const materials = /^(Grass|Leaves|Bark_|Rocks|CF5_WATER|MI_WindowGlass|MI_P3B_Water|MI_Vine|CUS_cloth|vegetables|Wicker010|MI_Trim|foods|Wood006|mdvl_palette|MI_Page|MI_MetalOrnaments|table-cloth|MI_Banner|menus)/;
  const queue = [], seen = new Set();
  let visited = false, submitted = 0;
  const effects = /^Dragon (breath smoke|flame and embers|surface and animal flames|ground scorch)$/;
  host.dataset.dragonWarmEligible = 'true';
  function submit(deadline) {
    if (host.dataset.dragonState && host.dataset.dragonState !== 'grounded') return;
    if (!visited) {
      scene.traverse(mesh => {
        if (!mesh.isMesh || Array.isArray(mesh.material) || !(effects.test(mesh.name) || (mesh.visible && materials.test(mesh.material.name)))) return;
        const key = [mesh.material.uuid, !!mesh.isInstancedMesh, !!mesh.geometry.attributes.color,
          !!mesh.geometry.attributes.aoBaked, !!mesh.instanceColor, !!mesh.receiveShadow].join('/');
        if (!seen.has(key)) {seen.add(key);effects.test(mesh.name) ? queue.push(mesh) : queue.unshift(mesh);}
      });
      visited = true;
    }
    const start = performance.now();
    while (queue.length && deadline.timeRemaining() > 1 && performance.now() - start < 3) {
      host.dataset.dragonWarmSubmitted = String(++submitted);
      renderer.compileAsync(queue.pop(), camera, scene).catch(error => console.warn('Mount shader preparation', error));
    }
    if (queue.length) requestIdleCallback(submit);
  }
  // First paint stays on the ordinary renderer path.
  requestAnimationFrame(() => requestAnimationFrame(() => requestIdleCallback(submit)));
}
