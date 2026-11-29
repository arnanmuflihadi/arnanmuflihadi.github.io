/* ============================================================
   Transit case-study scrollytelling: data-driven SVG layers
   ============================================================ */
(function () {
  "use strict";

  var DATA_VERSION = "?v=7";
  var NS = "http://www.w3.org/2000/svg";
  var MAP_W = 700;
  var MAP_H = 574;
  var MAP_PAD = 20;

  var scrolly = document.querySelector("[data-transit-scrolly]");
  if (!scrolly) return;

  // Keep a small, stable public surface for integrations without making the
  // narrative articles act like controls. A repeated script include should not
  // attach a second set of listeners to the same story.
  var controller = window.transitStory || window.TransitStory || {};
  window.transitStory = controller;
  window.TransitStory = controller;
  if (scrolly.__transitStoryInitialized) return;
  scrolly.__transitStoryInitialized = true;

  var stage = scrolly.querySelector(".scrolly-static-stage");
  var steps = Array.prototype.slice.call(scrolly.querySelectorAll("[data-scrolly-step]"));
  var note = scrolly.querySelector("[data-scrolly-note]");
  var kicker = scrolly.querySelector("[data-scrolly-kicker]");
  var caption = scrolly.querySelector("[data-scrolly-legend]");
  var progress = scrolly.querySelector("[data-scrolly-progress]");
  var stepNav = scrolly.querySelector("[data-transit-stepnav]");
  var reading = scrolly.querySelector("[data-transit-reading]");
  var mapRoot = scrolly.querySelector("[data-transit-data-map]");
  var svg = scrolly.querySelector("[data-map-svg]");
  var fallback = scrolly.querySelector("[data-transit-fallback]");
  var status = scrolly.querySelector("[data-map-status]");
  var announcement = scrolly.querySelector("[data-transit-announcement]");
  var summaryBox = scrolly.querySelector("[data-map-summary]");
  var legendBox = scrolly.querySelector("[data-map-legend]");
  var clipRect = scrolly.querySelector("[data-compare-clip]");
  var compareControl = scrolly.querySelector("[data-transit-compare]");
  var compareInput = scrolly.querySelector("[data-transit-split]");
  var compareLine = scrolly.querySelector("[data-transit-divider]");
  var labelLayer = scrolly.querySelector("[data-map-labels]");
  var layerNodes = {};

  Array.prototype.forEach.call(scrolly.querySelectorAll("[data-map-layer]"), function (node) {
    layerNodes[node.getAttribute("data-map-layer")] = node;
  });

  if (!stage || !steps.length || !mapRoot || !labelLayer) return;

  var activeIndex = -1;
  var activeTarget = "overview";
  var mapReady = false;
  var staticOnly = scrolly.hasAttribute("data-static-story");
  var mapFeatures = [];
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var navDots = [];
  var frame = 0;
  var lastScroll = window.scrollY;

  steps.forEach(function (step) {
    // Story chapters are articles, not faux buttons. Clear attributes left by
    // older builds so they retain their native, non-focusable semantics.
    step.removeAttribute("tabindex");
    step.removeAttribute("role");
    step.removeAttribute("aria-label");
  });

  if (stepNav) {
    steps.forEach(function (step, i) {
      var dot = document.createElement("button");
      dot.type = "button";
      dot.textContent = step.getAttribute("data-control-label") || step.getAttribute("data-kicker");
      dot.setAttribute("aria-controls", mapRoot.id);
      dot.addEventListener("click", function () {
        activateStep(i, true);
        setText(announcement, "Map chapter: " + dot.textContent);
      });
      stepNav.appendChild(dot);
      navDots.push(dot);
    });
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function setText(el, value) {
    if (el && value && el.textContent !== value) el.textContent = value;
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"]/g, function (m) {
      return {"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"}[m];
    });
  }

  function fmt(value, digits) {
    return Number(value).toLocaleString("en-US", {
      minimumFractionDigits: digits == null ? 2 : digits,
      maximumFractionDigits: digits == null ? 2 : digits
    });
  }

  function key(parts) {
    return parts.map(function (value) {
      return String(value || "").trim().toUpperCase();
    }).join("|");
  }

  function nameKey(value) {
    return String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function eachRing(geometry, callback) {
    if (!geometry) return;
    if (geometry.type === "Polygon") {
      geometry.coordinates.forEach(callback);
      return;
    }
    if (geometry.type === "MultiPolygon") {
      geometry.coordinates.forEach(function (poly) {
        poly.forEach(callback);
      });
    }
  }

  function geometryBounds(features) {
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;
    features.forEach(function (feature) {
      eachRing(feature.geometry, function (ring) {
        ring.forEach(function (coord) {
          minX = Math.min(minX, coord[0]);
          maxX = Math.max(maxX, coord[0]);
          minY = Math.min(minY, coord[1]);
          maxY = Math.max(maxY, coord[1]);
        });
      });
    });
    return {minX: minX, minY: minY, maxX: maxX, maxY: maxY};
  }

  function createProjection(bounds) {
    var scale = Math.min(
      (MAP_W - MAP_PAD * 2) / Math.max(bounds.maxX - bounds.minX, 0.0001),
      (MAP_H - MAP_PAD * 2) / Math.max(bounds.maxY - bounds.minY, 0.0001)
    );
    var mapWidth = (bounds.maxX - bounds.minX) * scale;
    var mapHeight = (bounds.maxY - bounds.minY) * scale;
    var offsetX = (MAP_W - mapWidth) / 2;
    var offsetY = (MAP_H - mapHeight) / 2;

    return function project(coord) {
      return [
        offsetX + (coord[0] - bounds.minX) * scale,
        offsetY + (bounds.maxY - coord[1]) * scale
      ];
    };
  }

  function pathFromGeometry(geometry, project) {
    var d = "";
    eachRing(geometry, function (ring) {
      ring.forEach(function (coord, index) {
        var p = project(coord);
        d += (index ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2);
      });
      d += "Z";
    });
    return d;
  }

  function centroidFromPathBounds(feature) {
    return {
      x: (feature.bounds.minX + feature.bounds.maxX) / 2,
      y: (feature.bounds.minY + feature.bounds.maxY) / 2
    };
  }

  function projectedBounds(geometry, project) {
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;
    eachRing(geometry, function (ring) {
      ring.forEach(function (coord) {
        var p = project(coord);
        minX = Math.min(minX, p[0]);
        maxX = Math.max(maxX, p[0]);
        minY = Math.min(minY, p[1]);
        maxY = Math.max(maxY, p[1]);
      });
    });
    return {minX: minX, minY: minY, maxX: maxX, maxY: maxY};
  }

  function scoreColor(value) {
    if (value == null || Number.isNaN(Number(value))) return "#2f3331";
    var v = Number(value);
    if (v < 10) return "#4395b7";
    if (v < 20) return "#89bbc5";
    if (v < 40) return "#f2d76b";
    if (v < 60) return "#ee9c29";
    if (v < 75) return "#db4a33";
    return "#a1173c";
  }

  function deltaColor(value) {
    if (value == null || Number.isNaN(Number(value))) return "#2f3331";
    var v = Number(value);
    if (v < 2) return "#f1ecd0";
    if (v < 5) return "#cfe7b5";
    if (v < 10) return "#85c98d";
    if (v < 15) return "#3b9e78";
    return "#0f6655";
  }

  function categoryColor(value) {
    return {
      "Sangat Rendah": "#d7191c",
      "Rendah": "#fdae61",
      "Sedang": "#ffffbf",
      "Tinggi": "#a6d96a",
      "Sangat Tinggi": "#1a9641"
    }[value] || "#3a3f3f";
  }

  function hotspotColor(value) {
    return {
      "Hot Spot 99%": "#a50026",
      "Hot Spot 95%": "#f46d43",
      "Tidak Signifikan": "#f0f0f0",
      "Cold Spot 95%": "#74add1",
      "Cold Spot 99%": "#313695"
    }[value] || "#f0f0f0";
  }

  function createPath(feature, fill, className) {
    var path = document.createElementNS(NS, "path");
    path.setAttribute("d", feature.path);
    path.setAttribute("class", className || "transit-map-path");
    path.setAttribute("fill", fill);
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("data-name", feature.record.kelurahan);

    var title = document.createElementNS(NS, "title");
    title.textContent = feature.record.kelurahan + " · A " + fmt(feature.record.skor_A) +
      " · B " + fmt(feature.record.skor_B) + " · delta " + fmt(feature.record.delta);
    path.appendChild(title);
    return path;
  }

  function appendLayer(name, fillFn) {
    var layer = layerNodes[name];
    if (!layer) return;
    layer.textContent = "";
    mapFeatures.forEach(function (feature) {
      var path = createPath(feature, fillFn(feature), "transit-map-path");
      layer.appendChild(path);
    });
  }

  function renderOutline() {
    var outline = scrolly.querySelector("[data-map-outline]");
    if (!outline) return;
    outline.textContent = "";
    mapFeatures.forEach(function (feature) {
      outline.appendChild(createPath(feature, "none", "transit-map-path"));
    });
  }

  function renderMapLayers() {
    appendLayer("overview", function (feature) { return scoreColor(feature.record.skor_B); });
    appendLayer("scenario-a", function (feature) { return scoreColor(feature.record.skor_A); });
    appendLayer("scenario-b", function (feature) { return scoreColor(feature.record.skor_B); });
    appendLayer("delta", function (feature) { return deltaColor(feature.record.delta); });
    appendLayer("categories", function (feature) { return categoryColor(feature.record.kat_B); });
    appendLayer("hotspot", function (feature) { return hotspotColor(feature.record.hs_skor_B); });
    appendLayer("compare-a", function (feature) { return scoreColor(feature.record.skor_A); });
    appendLayer("compare-b", function (feature) { return scoreColor(feature.record.skor_B); });
    renderOutline();
  }

  function labelRecord(name, kecamatan) {
    var prefix = String(name || "").toUpperCase();
    var kec = kecamatan ? String(kecamatan).toUpperCase() : "";
    var match = mapFeatures.find(function (feature) {
      return nameKey(feature.record.kelurahan) === nameKey(prefix) && (!kec || feature.record.kecamatan === kec);
    });
    return match || null;
  }

  function stateLabels(target) {
    if (target === "scenario-a") {
      return [
        {name: "KARET SEMANGGI", text: "Highest baseline", sub: "73.62"},
        {name: "ROROTAN", text: "Low periphery", sub: "1.43"}
      ];
    }
    if (target === "scenario-b" || target === "overview") {
      return [
        {name: "PETAMBURAN", text: "Highest access", sub: "84.23"},
        {name: "PONDOK RANGGON", text: "Lowest access", sub: "2.47"}
      ];
    }
    if (target === "delta" || target === "compare") {
      return [
        {name: "SUKABUMI UTARA", text: "Largest uplift", sub: "+32.83"}
      ];
    }
    if (target === "hotspot") {
      return [
        {name: "PETAMBURAN", text: "Hot Spot 99%", sub: "84.23"},
        {name: "KARET SEMANGGI", text: "Hot Spot 99%", sub: "80.47"},
        {name: "PONDOK RANGGON", text: "Cold Spot 99%", sub: "2.47"}
      ];
    }
    if (target === "synthesis") {
      return [
        {name: "PETAMBURAN", text: "Ceiling", sub: "84.23"},
        {name: "PONDOK RANGGON", text: "Floor", sub: "2.47"},
        {name: "SUKABUMI UTARA", text: "Max gain", sub: "+32.83"}
      ];
    }
    return [];
  }

  function renderLabels(target) {
    if (!mapReady) return;
    labelLayer.textContent = "";

    stateLabels(target).forEach(function (label, index) {
      var feature = labelRecord(label.name);
      if (!feature) return;
      var c = centroidFromPathBounds(feature);
      var anchorRight = c.x > MAP_W * 0.55;
      var dx = anchorRight ? -20 : 20;
      var dy = index % 2 ? 18 : -16;
      var textX = c.x + dx;
      var textY = c.y + dy;
      var g = document.createElementNS(NS, "g");
      g.setAttribute("class", "transit-map-label");

      var line = document.createElementNS(NS, "line");
      line.setAttribute("x1", c.x.toFixed(2));
      line.setAttribute("y1", c.y.toFixed(2));
      line.setAttribute("x2", textX.toFixed(2));
      line.setAttribute("y2", textY.toFixed(2));
      g.appendChild(line);

      var dot = document.createElementNS(NS, "circle");
      dot.setAttribute("cx", c.x.toFixed(2));
      dot.setAttribute("cy", c.y.toFixed(2));
      dot.setAttribute("r", "5.5");
      g.appendChild(dot);

      var text = document.createElementNS(NS, "text");
      text.setAttribute("x", textX.toFixed(2));
      text.setAttribute("y", textY.toFixed(2));
      text.setAttribute("text-anchor", anchorRight ? "end" : "start");
      text.textContent = label.text;
      var sub = document.createElementNS(NS, "tspan");
      sub.setAttribute("x", textX.toFixed(2));
      sub.setAttribute("dy", "16");
      sub.textContent = label.sub + " · " + label.name;
      text.appendChild(sub);
      g.appendChild(text);
      labelLayer.appendChild(g);
    });
  }

  function legendRows(title, rows) {
    if (legendBox) {
      legendBox.setAttribute("aria-label", title + ": " + rows.map(function (row) { return row[1]; }).join(", "));
    }
    return "<b>" + esc(title) + "</b>" + rows.map(function (row) {
      return "<div class=\"scrolly-map-legend__row\"><span class=\"scrolly-map-legend__swatch\" style=\"background:" +
        row[0] + "\"></span>" + esc(row[1]) + "</div>";
    }).join("");
  }

  function updateLegend(target) {
    if (!legendBox) return;
    if (target === "delta") {
      legendBox.dataset.legendType = "delta";
      legendBox.innerHTML = legendRows("Delta B - A", [
        ["#f1ecd0", "0–<2 pts"],
        ["#cfe7b5", "2–<5"],
        ["#85c98d", "5–<10"],
        ["#3b9e78", "10–<15"],
        ["#0f6655", "15+"]
      ]);
      return;
    }
    if (target === "categories") {
      legendBox.dataset.legendType = "categories";
      legendBox.innerHTML = legendRows("Scenario B category", [
        ["#d7191c", "Sangat Rendah"],
        ["#fdae61", "Rendah"],
        ["#ffffbf", "Sedang"],
        ["#a6d96a", "Tinggi"],
        ["#1a9641", "Sangat Tinggi"]
      ]);
      return;
    }
    if (target === "hotspot") {
      legendBox.dataset.legendType = "hotspot";
      legendBox.innerHTML = legendRows("Getis-Ord Gi*", [
        ["#a50026", "Hot Spot 99%"],
        ["#f46d43", "Hot Spot 95%"],
        ["#f0f0f0", "Not significant"],
        ["#74add1", "Cold Spot 95%"],
        ["#313695", "Cold Spot 99%"]
      ]);
      return;
    }
    legendBox.dataset.legendType = "score";
    var title = target === "compare" ? "Shared scenario score" : target === "scenario-a" ? "Scenario A score" : "Scenario B score";
    legendBox.innerHTML = legendRows(title + ", 0–100", [
      ["#4395b7", "0–<10"],
      ["#89bbc5", "10–<20"],
      ["#f2d76b", "20–<40"],
      ["#ee9c29", "40–<60"],
      ["#db4a33", "60–<75"],
      ["#a1173c", "75–100"]
    ]);
  }

  function summaryHtml(target) {
    if (!mapFeatures.length) return "Joining score records to kelurahan geometry…";
    var s = mapFeatures.summary;
    if (target === "scenario-a") {
      return "<span class=\"metric\">mean " + fmt(s.mean_skor_A) + "</span><span class=\"metric\">median " +
        fmt(s.median_skor_A) + "</span><strong>Scenario A</strong> maps the backbone network before Mikrotrans feeders.";
    }
    if (target === "scenario-b" || target === "overview") {
      return "<span class=\"metric\">mean " + fmt(s.mean_skor_B) + "</span><span class=\"metric\">max " +
        fmt(s.max_skor_B) + "</span><strong>Scenario B</strong> adds the full Jaklingko/Mikrotrans network.";
    }
    if (target === "delta") {
      return "<span class=\"metric\">mean +" + fmt(s.mean_delta) + "</span><span class=\"metric\">max +" +
        fmt(s.max_delta) + "</span><strong>Sukabumi Utara</strong> records the strongest Mikrotrans gain.";
    }
    if (target === "categories") {
      return "<span class=\"metric\">32 leave Very Low</span><span class=\"metric\">3 Very High</span>Scenario B remains dominated by low-access categories despite the feeder uplift.";
    }
    if (target === "hotspot") {
      return "<span class=\"metric\">75 Hot Spots</span><span class=\"metric\">77 Cold Spots</span>Getis-Ord Gi* confirms a broad core-periphery cluster pattern.";
    }
    if (target === "compare") {
      return "<span class=\"metric\">A mean " + fmt(s.mean_skor_A) + "</span><span class=\"metric\">B mean " +
        fmt(s.mean_skor_B) + "</span>The split view compares both score surfaces with identical geometry.";
    }
    return "<span class=\"metric\">34x gap</span><span class=\"metric\">rho 0.92-0.98</span>The final layer highlights the accessibility ceiling, floor, and strongest feeder gain.";
  }

  function setMapState(target) {
    activeTarget = target || "overview";
    if (!mapReady) return;
    if (mapRoot) mapRoot.setAttribute("data-map-state", activeTarget);
    if (compareControl) compareControl.hidden = activeTarget !== "compare";
    updateComparison();

    Object.keys(layerNodes).forEach(function (name) {
      var on = name === activeTarget;
      if (activeTarget === "overview") on = name === "overview";
      if (activeTarget === "synthesis") on = name === "scenario-b";
      if (activeTarget === "compare") on = name === "compare-a" || name === "compare-b";
      layerNodes[name].classList.toggle("is-active", on);
    });

    if (summaryBox) summaryBox.innerHTML = summaryHtml(activeTarget);
    updateLegend(activeTarget);
    renderLabels(activeTarget);
  }

  function updateComparison() {
    var percent = compareInput ? Number(compareInput.value) : 50;
    var position = (MAP_W * percent) / 100;
    stage.style.setProperty("--split", percent + "%");
    if (clipRect) {
      clipRect.setAttribute("x", position);
      clipRect.setAttribute("width", MAP_W - position);
    }
    if (compareLine) {
      compareLine.setAttribute("x1", position);
      compareLine.setAttribute("x2", position);
      compareLine.setAttribute("visibility", activeTarget === "compare" && percent > 0 && percent < 100 ? "visible" : "hidden");
    }
    if (compareInput) {
      compareInput.setAttribute("aria-valuetext", percent + "% Scenario A, " + (100 - percent) + "% Scenario B");
    }
  }

  function setActive(index) {
    index = clamp(index, 0, steps.length - 1);
    var step = steps[index];
    var target = step.getAttribute("data-layer-target") || "overview";
    var state = step.getAttribute("data-state") || target;

    if (index !== activeIndex) {
      activeIndex = index;
      steps.forEach(function (item, i) {
        item.classList.toggle("active", i === index);
        if (i === index) item.setAttribute("aria-current", "step");
        else item.removeAttribute("aria-current");
      });
      navDots.forEach(function (dot, i) {
        dot.classList.toggle("is-active", i === index);
        dot.classList.toggle("is-done", i < index);
        if (i === index) dot.setAttribute("aria-current", "step");
        else dot.removeAttribute("aria-current");
      });
      scrolly.setAttribute("data-state", state);
      if (mapReady) {
        setText(note, step.getAttribute("data-note"));
        setText(kicker, step.getAttribute("data-kicker"));
        setText(caption, step.getAttribute("data-legend"));
      }
      if (progress) progress.style.width = (((index + 1) / steps.length) * 100).toFixed(2) + "%";
      setMapState(target);
    }

    stage.style.setProperty("--scrolly-scale", reduceMotion ? "1" : (step.getAttribute("data-scale") || "1"));
    stage.style.setProperty("--scrolly-pan-x", reduceMotion ? "0%" : (step.getAttribute("data-pan-x") || "0%"));
    stage.style.setProperty("--scrolly-pan-y", reduceMotion ? "0%" : (step.getAttribute("data-pan-y") || "0%"));
  }

  function activateStep(index, shouldScroll) {
    index = clamp(Number(index) || 0, 0, steps.length - 1);
    setActive(index);
    if (shouldScroll) {
      var chapter = steps[index].getBoundingClientRect();
      var chapterCenter = (chapter.top + chapter.bottom) / 2;
      // Align the requested chapter with the same reading line used on scroll.
      window.scrollTo({ top: window.scrollY + chapterCenter - readingAnchor(), behavior: "instant" });
    }
    return index;
  }

  function dispatchStoryEvent(type, detail) {
    scrolly.dispatchEvent(new CustomEvent(type, {
      bubbles: true,
      detail: detail || {}
    }));
  }

  controller.element = scrolly;
  controller.activate = function (index, options) {
    return activateStep(index, Boolean(options && options.scroll));
  };
  controller.refresh = function () {
    setActive(activeIndex < 0 ? 0 : activeIndex);
    return controller.getState();
  };
  controller.getState = function () {
    return {
      activeIndex: activeIndex,
      activeTarget: activeTarget,
      mapReady: mapReady
    };
  };
  controller.getCount = function () { return steps.length; };
  controller.destroy = function () {
    if (dataObserver) dataObserver.disconnect();
    window.removeEventListener("scroll", scheduleReadingSync);
    if (frame) window.cancelAnimationFrame(frame);
  };
  scrolly.storyController = Object.freeze(controller);

  async function loadMapData() {
    if (status) status.textContent = "Loading interactive map…";
    try {
      var base = "maps/data/transit/";
      async function getJson(url) {
        var response = await fetch(base + url + DATA_VERSION);
        if (!response.ok) throw new Error("Map data returned HTTP " + response.status);
        return response.json();
      }
      var responses = await Promise.all([
        getJson("kelurahan.geojson"),
        getJson("kelurahan_accessibility_60m.json")
      ]);
      var kelurahan = responses[0];
      var accessibility = responses[1];
      if (!kelurahan.features.length || !accessibility.records.length || !accessibility.summary) {
        throw new Error("Incomplete transit map data");
      }
      var recordMap = new Map();
      accessibility.records.forEach(function (record) {
        recordMap.set(key([record.kelurahan, record.kecamatan, record.kotamadya]), record);
        [record.kelurahan, record.kelurahan_source].concat(record.aliases || []).forEach(function (name) {
          if (name) recordMap.set(nameKey(name), record);
        });
      });
      var project = createProjection(geometryBounds(kelurahan.features));

      mapFeatures = kelurahan.features.map(function (feature) {
        var p = feature.properties || {};
        var record = recordMap.get(key([p.kel, p.kec, p.kota])) || recordMap.get(nameKey(p.kel));
        if (!record) {
          record = {
            kelurahan: p.kel || "UNKNOWN",
            kecamatan: p.kec || "",
            kotamadya: p.kota || "",
            skor_A: null,
            skor_B: null,
            delta: null,
            kat_B: "",
            hs_skor_B: "",
            core_skor_B: ""
          };
        }
        return {
          geometry: feature.geometry,
          record: record,
          path: pathFromGeometry(feature.geometry, project),
          bounds: projectedBounds(feature.geometry, project)
        };
      });
      mapFeatures.summary = accessibility.summary;
      renderMapLayers();
      mapReady = true;
      mapRoot.classList.add("is-ready");
      if (status) status.hidden = true;
      if (svg) svg.removeAttribute("hidden");
      if (fallback) fallback.hidden = true;
      if (stepNav) stepNav.hidden = false;
      if (summaryBox) summaryBox.hidden = false;
      if (note) note.hidden = false;
      var selectedStep = activeIndex;
      activeIndex = -1;
      setActive(selectedStep < 0 ? 0 : selectedStep);
      syncReading(true);
      dispatchStoryEvent("story:layout", {
        featureCount: mapFeatures.length,
        mapReady: mapReady
      });
      dispatchStoryEvent("story:ready", {
        featureCount: mapFeatures.length,
        mapReady: mapReady
      });
    } catch (error) {
      if (status) status.textContent = "Interactive map unavailable. The static Scenario B map and the full analysis remain available.";
      dispatchStoryEvent("story:error", { error: error });
    }
  }

  if (window.matchMedia) {
    var motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    var onMotionChange = function () {
      reduceMotion = motionQuery.matches;
      controller.refresh();
    };
    if (motionQuery.addEventListener) motionQuery.addEventListener("change", onMotionChange);
    else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);
  }

  function readingAnchor() {
    return window.innerHeight * (window.innerWidth <= 720 ? 0.78 : 0.59);
  }

  function syncReading(force) {
    frame = 0;
    var scroll = window.scrollY;
    if (!reading || !mapReady || (!force && scroll === lastScroll)) return;
    lastScroll = scroll;
    var anchor = readingAnchor();
    var bounds = reading.getBoundingClientRect();
    if (bounds.top > anchor || bounds.bottom < anchor) return;
    var index = steps.findIndex(function (step) { return step.getBoundingClientRect().bottom >= anchor; });
    if (index >= 0) setActive(index);
  }

  function scheduleReadingSync() {
    if (!frame) frame = window.requestAnimationFrame(function () { syncReading(false); });
  }

  if (reading) window.addEventListener("scroll", scheduleReadingSync, { passive: true });
  if (compareInput) compareInput.addEventListener("input", updateComparison);
  updateComparison();
  setActive(0);

  document.querySelectorAll("[data-transit-embed]").forEach(function (embed) {
    var disclosure = embed.closest("details");
    if (!disclosure) return;
    var loadEmbed = function () {
      if (!disclosure.open) return;
      embed.src = embed.getAttribute("data-transit-embed");
      disclosure.removeEventListener("toggle", loadEmbed);
    };
    disclosure.hidden = false;
    disclosure.addEventListener("toggle", loadEmbed);
    if (disclosure.open) loadEmbed();
  });

  if (staticOnly) {
    scrolly.classList.add("is-static-manual");
    if (status) status.textContent = "Static accessibility figure — load the interactive map below for live geometry.";
    dispatchStoryEvent("story:layout", { mapReady: false, static: true });
    dispatchStoryEvent("story:ready", { mapReady: false, static: true });
    return;
  }

  // The kelurahan geojson + accessibility data is several MB — only fetch it
  // once the scrollytelling section is actually about to enter view, not on
  // initial page load for visitors who never scroll this far.
  if ("IntersectionObserver" in window) {
    var dataObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            dataObserver.disconnect();
            loadMapData();
          }
        });
      },
      { rootMargin: "600px 0px" }
    );
    dataObserver.observe(scrolly);
  } else {
    loadMapData();
  }
})();
