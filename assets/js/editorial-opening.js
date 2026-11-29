(() => {
  const opening = document.querySelector('[data-cut-opening]');
  if (!opening) return;

  const replay = opening.querySelector('[data-cut-replay]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function play() {
    opening.classList.remove('cut-playing');
    // Reset the keyframes when the opening has already played.
    void opening.offsetWidth;
    opening.classList.add('cut-playing');
  }

  function syncMotionPreference() {
    replay.hidden = reducedMotion.matches;
    if (reducedMotion.matches) opening.classList.remove('cut-playing');
  }

  replay.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    play();
  });
  reducedMotion.addEventListener('change', syncMotionPreference);
  syncMotionPreference();
  if (!reducedMotion.matches && !location.hash) play();
})();
