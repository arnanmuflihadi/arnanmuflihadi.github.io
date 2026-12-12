/* Home hero: a 3D vortex of study-map fragments behind a cycling headline.
   Fragments orbit the headline and drift toward the viewer; scrolling spins the vortex
   in the scroll direction. Each headline change reskins the fragments with that study.
   Stops off screen, in a background tab and on request. One still frame with reduced motion. */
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
  const STUDIES = [
    { key: 'transit', phrase: 'transit access.', title: 'Jakarta transit accessibility', href: 'project-transit.html' },
    { key: 'pangan', phrase: 'rice routes.', title: 'Critical roads for rice in West Java', href: 'project-pangan.html' },
    { key: 'cbd', phrase: 'business centers.', title: 'Indonesia’s business centers', href: 'project-cbd.html' },
    { key: 'alphaearth-food', phrase: 'paddy fields.', title: 'Historical paddy screening', href: 'project-alphaearth-food.html' },
    { key: 'mbr', phrase: 'low-income areas.', title: 'Low-income community proxy', href: 'project-mbr.html' },
    { key: 'bandung-cafe', phrase: 'café sites.', title: 'Bandung café site screening', href: 'project-bandung-cafe.html' }
  ];
  const src = (s) => `url("${IMG}${s.key}-640.webp")`;
  const STEP_MS = 4200;
  const TAU = Math.PI * 2;

  // Depth of the vortex in px: fragments are born at FAR and pass the viewer at NEAR.
  const FAR = -1300;
  const NEAR = 320;

  // Seeded random, so the composition is the same on every visit.
  let seed = 11;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  const phone = window.matchMedia('(max-width: 760px)').matches;
  const N = phone ? 30 : 40;
  const tiles = [];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < N; i++) {
    const el = document.createElement('span');
    el.className = 'frag-tile';
    const w = Math.round((phone ? 54 : 76) + rand() * (phone ? 46 : 74));
    const h = Math.round(w * (0.6 + rand() * 0.22));
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    el.style.backgroundPosition = `${Math.round(rand() * 100)}% ${Math.round(rand() * 100)}%`;
    const study = i % STUDIES.length;
    el.style.backgroundImage = src(STUDIES[study]);
    frag.appendChild(el);
    tiles.push({
      el, w, h, study,
      a: rand() * TAU,              // angle around the headline
      r: 0.38 + rand() * 0.62,      // distance from the headline, as a share of the field
      z: rand(),                    // position along the depth, 0 far to 1 near
      tx: (rand() - 0.5) * 60,      // fixed tilt, degrees
      ty: (rand() - 0.5) * 80,
      tz: (rand() - 0.5) * 50,
      roll: (rand() - 0.5) * 0.5,   // own slow rotation, rad/s
      fade: 1, swapAt: 0, next: -1
    });
  }
  field.appendChild(frag);

  let cx = 0, cy = 0, rx = 0, ry = 0;
  const measure = () => {
    const f = field.getBoundingClientRect();
    const t = title.getBoundingClientRect();
    cx = t.left + t.width / 2 - f.left;
    cy = t.top + t.height / 2 - f.top;
    rx = f.width * (phone ? 0.62 : 0.56);
    ry = f.height * 0.56;
    field.style.perspectiveOrigin = `${cx}px ${cy}px`;
    field.style.setProperty('--cx', `${(cx / f.width) * 100}%`);
    field.style.setProperty('--cy', `${(cy / f.height) * 100}%`);
  };

  const smooth = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

  let spin = 0;       // vortex angle, rad
  let travel = 0;     // depth travel, share of the depth
  let boost = 0;      // extra spin from scrolling, signed rad/s
  let clock = 0;      // animation time, s

  const draw = (now) => {
    for (const p of tiles) {
      if (p.next >= 0) {
        const k = now - p.swapAt;
        if (k >= 0 && k < 220) p.fade = 1 - k / 220;
        else if (k >= 220) {
          if (p.study !== p.next) { p.study = p.next; p.el.style.backgroundImage = src(STUDIES[p.study]); }
          p.fade = Math.min(1, (k - 220) / 320);
          if (p.fade >= 1) p.next = -1;
        }
      }
      const d = (p.z + travel) % 1;
      const z = FAR + d * (NEAR - FAR);
      const ang = p.a + spin;
      const x = cx + Math.cos(ang) * p.r * rx - p.w / 2;
      const y = cy + Math.sin(ang) * p.r * ry - p.h / 2;
      const o = smooth(d / 0.22) * smooth((1 - d) / 0.14) * p.fade;
      p.el.style.opacity = o.toFixed(3);
      p.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${z.toFixed(1)}px) `
        + `rotateZ(${(p.tz + p.roll * clock * 57.3).toFixed(1)}deg) rotateY(${p.ty}deg) rotateX(${p.tx}deg)`;
    }
  };

  let raf = 0;
  let last = 0;
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    clock += dt;
    boost *= Math.exp(-dt * 2.2);
    spin += (0.07 + boost) * dt;
    travel += (0.045 + Math.abs(boost) * 0.16) * dt;
    draw(now);
    raf = requestAnimationFrame(frame);
  };

  // Scrolling spins the vortex in the direction of the scroll.
  let lastY = window.scrollY;
  window.addEventListener('scroll', () => {
    const dy = window.scrollY - lastY;
    lastY = window.scrollY;
    if (!running()) return;
    boost = Math.max(-3, Math.min(3, boost + dy * 0.006));
  }, { passive: true });

  const reskin = (idx) => {
    const now = performance.now();
    tiles.forEach((p, i) => {
      p.next = idx < 0 ? i % STUDIES.length : idx;
      p.swapAt = now + rand() * 650;
    });
  };

  const show = (idx) => {
    const s = idx < 0 ? null : STUDIES[idx];
    const phrase = document.createElement('span');
    phrase.className = 'frag-phrase';
    phrase.textContent = s ? s.phrase : 'decisions into space.';
    if (s) {
      const chip = document.createElement('span');
      chip.className = 'frag-chip';
      chip.style.backgroundImage = src(s);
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
    reskin(idx);
  };

  let step = 0;
  let timer = 0;
  let onScreen = true;
  let userPaused = false;
  const running = () => !reduce.matches && !userPaused && onScreen && !document.hidden;
  const tick = () => { step = (step + 1) % (STUDIES.length + 1); show(step - 1); };
  const sync = () => {
    clearInterval(timer);
    cancelAnimationFrame(raf);
    timer = 0;
    raf = 0;
    if (running()) {
      timer = setInterval(tick, STEP_MS);
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else {
      boost = 0;
      for (const p of tiles) { p.fade = 1; p.next = -1; }
      draw(performance.now());
    }
    if (pause) pause.hidden = reduce.matches;
  };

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

  measure();
  if (reduce.matches) travel = 0.35;
  show(-1);
  for (const p of tiles) { p.fade = 1; p.next = -1; }
  sync();
})();
