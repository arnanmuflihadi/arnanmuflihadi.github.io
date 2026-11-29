(() => {
  const index = document.querySelector('[data-study-index]');
  if (!index) return;

  const images = new Map(
    Array.from(index.querySelectorAll('[data-preview-image]'), image => [image.dataset.previewImage, image])
  );
  let active = index.querySelector('[data-preview-active]');

  function preview(event) {
    const link = event.target.closest('[data-preview-link]');
    if (!link || link === active) return;

    const nextImage = images.get(link.dataset.previewLink);
    if (!nextImage) return;

    images.get(active.dataset.previewLink).hidden = true;
    active.removeAttribute('data-preview-active');
    link.setAttribute('data-preview-active', '');
    nextImage.hidden = false;
    active = link;
  }

  index.addEventListener('pointerover', event => {
    if (event.pointerType !== 'touch') preview(event);
  });
  index.addEventListener('focusin', preview);
})();
