/* Cartographic motion: scroll depth, angled-cut reveals and the transit camera.
   Works with the existing scripts; does nothing when reduced motion is on. */
(() => {
  const root = document.documentElement;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  if (reduce.matches) { root.classList.remove('cm'); return; }
  root.classList.add('cm');

  /* Angled-cut reveals. Observe the unclipped parent: a closed cut has no visible area. */
  const revealSel = [
    '.cut-project .cut-art', '.cut-work-row .cut-art', '.cut-about-portrait',
    '.editorial-about > img', '.editorial-atlas-image img', '.cut-case-map > img'
  ].join(',');
  const reveals = [...document.querySelectorAll(revealSel)];
  document.querySelectorAll('.cut-projects .cut-project').forEach((card, i) => {
    const art = card.querySelector('.cut-art');
    if (art) art.style.setProperty('--cm-d', `${(i * 0.14).toFixed(2)}s`);
  });
  const groups = new Map();
  reveals.forEach((el) => {
    const host = el.closest('a, figure, section, .cut-about-portrait-panel, .editorial-atlas-image') || el.parentElement;
    if (!groups.has(host)) groups.set(host, []);
    groups.get(host).push(el);
  });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        (groups.get(e.target) || []).forEach((el) => el.classList.add('is-in'));
        io.unobserve(e.target);
      });
    }, { threshold: 0.18 });
    groups.forEach((_, host) => io.observe(host));
  } else {
    reveals.forEach((el) => el.classList.add('is-in'));
  }

  const tasks = [];

  /* Cover scenes: progress 0 at rest, 1 when the cover has scrolled away */
  document.querySelectorAll('.cut-hero, .editorial-case-hero').forEach((hero) => {
    tasks.push(() => {
      const r = hero.getBoundingClientRect();
      if (r.bottom < 0) return;
      hero.style.setProperty('--hp', clamp(-r.top / r.height).toFixed(4));
    });
  });

  /* Work rows: the study image drifts inside its cut */
  document.querySelectorAll('.cut-work-row .cut-art').forEach((art) => {
    tasks.push(() => {
      const r = art.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;
      const off = (r.top + r.height / 2 - window.innerHeight / 2) / window.innerHeight;
      art.style.setProperty('--py', `${(clamp(off, -1, 1) * -4).toFixed(2)}%`);
    });
  });

  /* Transit story */
  const story = document.querySelector('[data-transit-scrolly]');
  if (story) {
    const stepsBox = story.querySelector('.scrolly-static-steps');
    const anchor = () => window.innerHeight * (window.innerWidth <= 720 ? 0.78 : 0.59);
    if (stepsBox) {
      tasks.push(() => {
        const r = stepsBox.getBoundingClientRect();
        if (r.bottom < -100 || r.top > window.innerHeight + 100) return;
        stepsBox.style.setProperty('--read', clamp((anchor() - r.top) / r.height).toFixed(4));
      });
    }

    /* Camera: steps name a kelurahan and a zoom ("SUKABUMI UTARA|1.75").
       Converts its map position into the pan the story script already applies. */
    const frameCamera = () => {
      const svg = story.querySelector('[data-map-svg]');
      if (!svg || svg.hasAttribute('hidden')) return;
      const w = svg.clientWidth;
      const h = svg.clientHeight;
      const vb = svg.viewBox && svg.viewBox.baseVal;
      if (!w || !h || !vb || !vb.width) return;
      const k = Math.min(w / vb.width, h / vb.height);
      const ox = (w - vb.width * k) / 2;
      const oy = (h - vb.height * k) / 2;
      story.querySelectorAll('[data-camera]').forEach((step) => {
        const [name, zoom] = step.dataset.camera.split('|');
        const s = Number(zoom) || 1;
        const path = svg.querySelector(`path[data-name="${name}"]`);
        if (!path) return;
        const b = path.getBBox();
        const fx = (ox + (b.x + b.width / 2) * k) / w;
        const fy = (oy + (b.y + b.height / 2) * k) / h;
        const m = ((s - 1) / 2) * 100;
        step.dataset.scale = String(s);
        step.dataset.panX = `${clamp(-(fx - 0.5) * s * 100, -m, m).toFixed(2)}%`;
        step.dataset.panY = `${clamp(-(fy - 0.5) * s * 100, -m, m).toFixed(2)}%`;
      });
      const ctl = window.transitStory;
      if (ctl && typeof ctl.refresh === 'function') ctl.refresh();
    };
    story.addEventListener('story:ready', () => requestAnimationFrame(frameCamera));
    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(frameCamera, 200); });
  }

  if (tasks.length) {
    let ticking = false;
    const run = () => { ticking = false; tasks.forEach((t) => t()); };
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(run); } };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    run();
  }
})();
