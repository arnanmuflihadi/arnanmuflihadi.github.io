// Route existing landscape bookmarks to the dedicated, opt-in Atlas entry.
(function () {
  "use strict";
  var entry = new URL(location.href);
  var params = entry.searchParams;
  if (params.get("experience") === "professional") return;
  var landscape = params.has("project") || params.has("island-review") ||
    params.has("dev-town") || params.get("experience") === "adventure" ||
    params.get("experience") === "rpg";
  if (!landscape) return;
  var next = new URL("atlas-landscape.html", entry);
  next.search = entry.search;
  next.hash = entry.hash;
  location.replace(next);
})();
