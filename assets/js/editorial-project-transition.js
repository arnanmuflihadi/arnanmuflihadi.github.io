(() => {
  let selected;

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a');
    const image = link?.querySelector('[data-cut-cover]');
    selected = image ? {
      image,
      name: link.getAttribute('href') === 'project-transit.html' ? 'transit-map' : 'study-cover',
    } : null;
  });

  window.addEventListener('pageswap', event => {
    if (!event.viewTransition || !selected) return;
    const { image, name } = selected;
    image.style.viewTransitionName = name;
    function reset() { image.style.removeProperty('view-transition-name'); }
    event.viewTransition.finished.then(reset, reset);
  });
})();
