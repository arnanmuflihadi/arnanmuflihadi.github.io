/* Read the stored preference synchronously before the first style sheet. */
(function () {
  "use strict";
  var theme;
  try { theme = window.localStorage.getItem("theme"); } catch (_) {}
  if (theme !== "light" && theme !== "dark") {
    theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  document.documentElement.dataset.theme = theme;
})();
