// The adventure runs in the same origin as the portfolio and keeps case studies accessible.
document.addEventListener('click', event => {
 const control = event.target.closest?.('button[data-take-control], button[data-atlas-mode]');
 if (!control) return;
 event.preventDefault();
 event.stopImmediatePropagation();
 location.href = new URL('./review/', location.href).href;
}, true);
