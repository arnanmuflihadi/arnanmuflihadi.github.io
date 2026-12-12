/* Home hero: a WebGL vortex of study-map fragments behind a cycling headline.
   Fragments orbit the headline and drift toward the viewer, in focus at mid depth and
   blurred near and far (depth of field, drawn in the shader). Scrolling spins the vortex
   in the scroll direction; each headline change reskins the fragments with that study.
   Three.js is the site's shared atlas build, loaded after the page has painted.
   Stops off screen, in a background tab and on request. One still frame with reduced motion.
   Without WebGL the hero stays text only. */
(() => {
  const hero = document.querySelector('[data-frag-hero]');
  if (!hero) return;
  const field = hero.querySelector('.frag-field');
  const title = hero.querySelector('.frag-title');
  const line = hero.querySelector('.frag-line');
  const foot = hero.querySelector('[data-frag-source]');
  const pause = hero.querySelector('[data-frag-pause]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const IMG = 'assets/img/editorial/studies/';
  const THREE_URL = new URL('assets/js/vendor/three-atlas.module.js?v=16', document.baseURI).href;
  const STUDIES = [
    { key: 'transit', phrase: 'transit access.', title: 'Jakarta transit accessibility', href: 'project-transit.html' },
    { key: 'pangan', phrase: 'rice routes.', title: 'Critical roads for rice in West Java', href: 'project-pangan.html' },
    { key: 'cbd', phrase: 'business centers.', title: 'Indonesia’s business centers', href: 'project-cbd.html' },
    { key: 'alphaearth-food', phrase: 'paddy fields.', title: 'Historical paddy screening', href: 'project-alphaearth-food.html' },
    { key: 'mbr', phrase: 'low-income areas.', title: 'Low-income community proxy', href: 'project-mbr.html' },
    { key: 'bandung-cafe', phrase: 'café sites.', title: 'Bandung café site screening', href: 'project-bandung-cafe.html' }
  ];
  const imgUrl = (s) => `${IMG}${s.key}-640.webp`;
  const STEP_MS = 4200;
  const TAU = Math.PI * 2;
  const DEG = Math.PI / 180;

  // Depth in px around the headline plane: born at FAR, pass the viewer at NEAR, sharp at FOCUS.
  const CAM = 1000;
  const FAR = -1300;
  const NEAR = 320;
  const FOCUS = -160;
  // Share of each quad left around the cut, so blurred edges can spread past it.
  const PAD = 0.08;

  let seed = 11;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  const phone = window.matchMedia('(max-width: 760px)').matches;
  const N = phone ? 30 : 44;
  const tiles = [];
  for (let i = 0; i < N; i++) {
    const w = Math.round((phone ? 56 : 80) + rand() * (phone ? 50 : 84));
    const h = Math.round(w * (0.6 + rand() * 0.22));
    tiles.push({
      w, h, study: i % STUDIES.length,
      cx: rand(), cy: rand(),          // crop position within the map
      a: rand() * TAU,
      r: 0.38 + rand() * 0.62,
      z: rand(),
      tx: (rand() - 0.5) * 60,
      ty: (rand() - 0.5) * 80,
      tz: (rand() - 0.5) * 50,
      roll: (rand() - 0.5) * 0.5,
      fade: 1, swapAt: 0, next: -1,
      mesh: null
    });
  }

  /* ---------- Headline cycle ---------- */
  const show = (idx) => {
    const s = idx < 0 ? null : STUDIES[idx];
    const phrase = document.createElement('span');
    phrase.className = 'frag-phrase';
    phrase.textContent = s ? s.phrase : 'decisions into space.';
    if (s) {
      const chip = document.createElement('span');
      chip.className = 'frag-chip';
      chip.style.backgroundImage = `url("${imgUrl(s)}")`;
      phrase.appendChild(chip);
    }
    line.replaceChildren(phrase);
    if (s) {
      const a = document.createElement('a');
      a.href = s.href;
      a.textContent = s.title;
      foot.replaceChildren('Fragments from ', a);
    } else {
      foot.textContent = 'Fragments from six studies';
    }
    const now = performance.now();
    tiles.forEach((p, i) => {
      p.next = idx < 0 ? i % STUDIES.length : idx;
      p.swapAt = now + rand() * 650;
    });
  };

  /* ---------- Scene ---------- */
  let THREE = null, renderer = null, scene = null, camera = null, textures = [];
  let W = 0, H = 0, cx = 0, cy = 0, rx = 0, ry = 0;
  let intro = 0;

  const VERT = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const FRAG = `
    uniform sampler2D map;
    uniform vec4 crop;
    uniform float blur;
    uniform float opacity;
    varying vec2 vUv;
    const float PAD = ${PAD.toFixed(3)};
    vec4 sampleCut(vec2 q, float bias) {
      return texture2D(map, crop.xy + clamp(q, 0.0, 1.0) * crop.zw, bias);
    }
    void main() {
      vec2 q = (vUv - PAD) / (1.0 - 2.0 * PAD);
      float bias = blur * 3.2;
      float r = blur * 0.04;
      vec4 c = sampleCut(q, bias);
      for (int i = 0; i < 8; i++) {
        float t = float(i) * 0.7853982;
        c += sampleCut(q + vec2(cos(t), sin(t)) * r, bias);
      }
      c /= 9.0;
      float s = 0.006 + blur * 0.085;
      float m = smoothstep(-s, s, q.x - 0.14 * q.y)
              * smoothstep(-s, s, 0.86 + 0.14 * q.y - q.x)
              * smoothstep(-s, s, q.y)
              * smoothstep(-s, s, 1.0 - q.y);
      float a = m * opacity;
      if (a < 0.003) discard;
      gl_FragColor = vec4(c.rgb, a);
    }`;

  const cropFor = (p) => {
    const img = textures[p.study] && textures[p.study].image;
    const iw = img ? img.naturalWidth || img.width : 640;
    const ih = img ? img.naturalHeight || img.height : 430;
    const sx = 1 / 3;
    const sy = Math.min(1, (iw * sx) / (p.w / p.h) / ih);
    return [p.cx * (1 - sx), p.cy * (1 - sy), sx, sy];
  };
  // The crop is a plain {x, y, z, w} object, which three.js uploads as a vec4.
  const setCrop = (v, p) => { [v.x, v.y, v.z, v.w] = cropFor(p); };

  const measure = () => {
    const f = field.getBoundingClientRect();
    const t = title.getBoundingClientRect();
    W = Math.max(1, f.width);
    H = Math.max(1, f.height);
    cx = t.left + t.width / 2 - f.left;
    cy = t.top + t.height / 2 - f.top;
    rx = W * (phone ? 0.62 : 0.56);
    ry = H * 0.56;
    field.style.setProperty('--cx', `${(cx / W) * 100}%`);
    field.style.setProperty('--cy', `${(cy / H) * 100}%`);
    if (!renderer) return;
    renderer.setSize(W, H, false);
    // The vanishing point sits on the headline: a wider virtual frame centred on it.
    const fullW = 2 * Math.max(cx, W - cx);
    const fullH = 2 * Math.max(cy, H - cy);
    camera.fov = 2 * Math.atan(fullH / 2 / CAM) / DEG;
    camera.aspect = fullW / fullH;
    camera.setViewOffset(fullW, fullH, fullW / 2 - cx, fullH / 2 - cy, W, H);
    camera.updateProjectionMatrix();
  };

  const smooth = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

  let spin = 0, travel = reduce.matches ? 0.35 : 0, boost = 0, clock = 0;

  const draw = (now) => {
    if (!renderer) return;
    for (const p of tiles) {
      const u = p.mesh.material.uniforms;
      if (p.next >= 0) {
        const k = now - p.swapAt;
        if (k >= 0 && k < 220) p.fade = 1 - k / 220;
        else if (k >= 220) {
          if (p.study !== p.next) {
            p.study = p.next;
            u.map.value = textures[p.study];
            setCrop(u.crop.value, p);
          }
          p.fade = Math.min(1, (k - 220) / 320);
          if (p.fade >= 1) p.next = -1;
        }
      }
      const d = (p.z + travel) % 1;
      const z = FAR + d * (NEAR - FAR);
      const ang = p.a + spin;
      p.mesh.position.set(Math.cos(ang) * p.r * rx, -Math.sin(ang) * p.r * ry, z);
      p.mesh.rotation.set(p.tx * DEG, p.ty * DEG, (p.tz + p.roll * clock * 57.3) * DEG);
      u.opacity.value = smooth(d / 0.2) * smooth((1 - d) / 0.14) * p.fade * intro;
      u.blur.value = z > FOCUS ? Math.min(1, (z - FOCUS) / 440) : Math.min(1, (FOCUS - z) / 900);
    }
    renderer.render(scene, camera);
  };

  /* ---------- Loop and controls ---------- */
  let raf = 0, last = 0, timer = 0, step = 0, onScreen = true, userPaused = false;
  const running = () => !reduce.matches && !userPaused && onScreen && !document.hidden;

  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    clock += dt;
    intro = Math.min(1, intro + dt / 1.2);
    boost *= Math.exp(-dt * 2.2);
    spin += (0.07 + boost) * dt;
    travel += (0.045 + Math.abs(boost) * 0.16) * dt;
    draw(now);
    raf = requestAnimationFrame(frame);
  };

  const tick = () => { step = (step + 1) % (STUDIES.length + 1); show(step - 1); };
  const sync = () => {
    clearInterval(timer);
    cancelAnimationFrame(raf);
    timer = 0;
    raf = 0;
    if (running()) {
      timer = setInterval(tick, STEP_MS);
      if (renderer) { last = performance.now(); raf = requestAnimationFrame(frame); }
    } else {
      boost = 0;
      for (const p of tiles) { p.fade = 1; p.next = -1; }
      if (renderer && reduce.matches) intro = 1;
      draw(performance.now());
    }
    if (pause) pause.hidden = reduce.matches;
  };

  let lastY = window.scrollY;
  window.addEventListener('scroll', () => {
    const dy = window.scrollY - lastY;
    lastY = window.scrollY;
    if (running()) boost = Math.max(-3, Math.min(3, boost + dy * 0.006));
  }, { passive: true });

  if (pause) {
    pause.addEventListener('click', () => {
      userPaused = !userPaused;
      pause.textContent = userPaused ? 'Play animation' : 'Pause animation';
      pause.setAttribute('aria-pressed', String(userPaused));
      sync();
    });
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); }, { threshold: 0 }).observe(hero);
  }
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => { measure(); if (!raf) draw(performance.now()); }).observe(hero);
  }
  document.addEventListener('visibilitychange', sync);
  reduce.addEventListener('change', () => { step = 0; show(-1); sync(); });

  /* ---------- Boot ---------- */
  const loadImage = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

  const boot = async () => {
    const probe = document.createElement('canvas');
    if (!probe.getContext('webgl2') && !probe.getContext('webgl')) return;
    const [mod, imgs] = await Promise.all([import(THREE_URL), Promise.all(STUDIES.map((s) => loadImage(imgUrl(s))))]);
    THREE = mod;
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.className = 'frag-canvas';
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(45, 1, 1, 4000);
    camera.position.set(0, 0, CAM);
    textures = imgs.map((img) => {
      const t = new THREE.CanvasTexture(img);
      t.anisotropy = 4;
      return t;
    });
    const quad = new THREE.PlaneGeometry(1, 1);
    for (const p of tiles) {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          map: { value: textures[p.study] },
          crop: { value: { x: 0, y: 0, z: 0, w: 0 } },
          blur: { value: 0 },
          opacity: { value: 0 }
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      setCrop(material.uniforms.crop.value, p);
      p.mesh = new THREE.Mesh(quad, material);
      p.mesh.scale.set(p.w / (1 - 2 * PAD), p.h / (1 - 2 * PAD), 1);
      scene.add(p.mesh);
    }
    field.appendChild(renderer.domElement);
    measure();
    sync();
  };

  measure();
  show(-1);
  for (const p of tiles) { p.fade = 1; p.next = -1; }
  sync();
  const start = () => boot().catch(() => { renderer = null; });
  if (document.readyState === 'complete') setTimeout(start, 0);
  else window.addEventListener('load', () => setTimeout(start, 0), { once: true });
})();
