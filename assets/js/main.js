/* ============================================================
   Portfolio interactions — vanilla JS, no dependencies
   ============================================================ */
(function () {
  "use strict";

  /* ---------- Editorial entrance + motion system ---------- */
  window.requestAnimationFrame(function () {
    window.requestAnimationFrame(function () {
      document.documentElement.classList.add("is-ready");
    });
  });

  var editorialInView = document.querySelectorAll("[data-editorial-motion]");
  if (editorialInView.length && "IntersectionObserver" in window) {
    var entranceObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("editorial-arrived");
        entranceObserver.unobserve(entry.target);
      });
    }, {threshold: 0.16});
    editorialInView.forEach(function (element) {
      entranceObserver.observe(element);
    });
  }

  /* ---------- Theme (light/dark, persisted) ---------- */
  /* data-theme itself is already set pre-paint by theme-init.js; this just
     wires up the toggle button and its aria state. */
  var root = document.documentElement;
  var themeControls = document.querySelectorAll("[data-theme-toggle]");
  var systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  var manualTheme;
  try { manualTheme = localStorage.getItem("theme"); } catch (_) {}

  function updateTheme(theme) {
    root.dataset.theme = theme;
    var dark = theme === "dark";
    var action = dark ? "Use light mode" : "Use dark mode";
    themeControls.forEach(function (button) {
      var label = button.querySelector("[data-theme-label]");
      if (label) {
        label.textContent = dark ? "Light" : "Dark";
        button.hidden = false;
      } else {
        button.setAttribute("aria-pressed", String(dark));
      }
      button.setAttribute("aria-label", action);
      button.setAttribute("title", action);
    });
  }

  function syncSystemTheme() {
    updateTheme(manualTheme || (systemTheme.matches ? "dark" : "light"));
  }

  themeControls.forEach(function (button) {
    button.addEventListener("click", function () {
      manualTheme = root.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem("theme", manualTheme); } catch (_) {}
      updateTheme(manualTheme);
    });
  });
  if (manualTheme !== "light" && manualTheme !== "dark") manualTheme = null;
  if (systemTheme.addEventListener) systemTheme.addEventListener("change", syncSystemTheme);
  window.addEventListener("storage", function (event) {
    if (event.key !== "theme" && event.key !== null) return;
    manualTheme = ["light", "dark"].includes(event.newValue) ? event.newValue : null;
    syncSystemTheme();
  });
  syncSystemTheme();

  /* ---------- Current year ---------- */
  document.querySelectorAll("[data-year]").forEach(function (e) {
    e.textContent = new Date().getFullYear();
  });

  /* ---------- Page-local ambient motion preference ---------- */
  var ambientToggle = document.querySelector("[data-ambient-toggle]");
  if (ambientToggle && window.matchMedia) {
    var ambientQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    var ambientEnabled = !ambientQuery.matches;
    function renderAmbientToggle() {
      var effective = ambientEnabled && !ambientQuery.matches;
      ambientToggle.disabled = ambientQuery.matches;
      ambientToggle.setAttribute("aria-pressed", effective ? "true" : "false");
      ambientToggle.innerHTML = "Ambient motion <span>" + (ambientQuery.matches ? "Reduced" : (ambientEnabled ? "On" : "Paused")) + "</span>";
      ambientToggle.dispatchEvent(new CustomEvent("ambient:change", {
        bubbles: true,
        detail: { enabled: effective }
      }));
    }
    ambientToggle.addEventListener("click", function () {
      if (ambientQuery.matches) return;
      ambientEnabled = !ambientEnabled;
      renderAmbientToggle();
    });
    if (ambientQuery.addEventListener) ambientQuery.addEventListener("change", renderAmbientToggle);
    else if (ambientQuery.addListener) ambientQuery.addListener(renderAmbientToggle);
    renderAmbientToggle();
  }

  /* ---------- Accessible lightbox for figures ---------- */
  var zoomFrames = Array.prototype.slice.call(document.querySelectorAll("[data-zoom]")).filter(function (frame) {
    return !!frame.querySelector("img");
  });
  if (zoomFrames.length) {
    var lb = document.createElement("div");
    lb.className = "lb";
    lb.hidden = true;
    lb.setAttribute("role", "dialog");
    lb.setAttribute("aria-modal", "true");
    lb.setAttribute("aria-labelledby", "lb-title");
    lb.innerHTML =
      '<h2 class="lb__title" id="lb-title">Figure preview</h2>' +
      '<button class="lb__close" type="button" aria-label="Close figure preview"><span class="ms" aria-hidden="true">close</span></button>' +
      '<img alt="">' +
      '<div class="lb__cap"></div>';
    document.body.appendChild(lb);
    var lbImg = lb.querySelector("img");
    var lbCap = lb.querySelector(".lb__cap");
    var lbClose = lb.querySelector(".lb__close");
    var lbTrigger = null;
    var bodyOverflow = "";
    var closeTimer = null;

    function openLB(src, cap, trigger) {
      if (closeTimer) { window.clearTimeout(closeTimer); closeTimer = null; }
      lbTrigger = trigger;
      lbImg.src = src;
      lbImg.alt = cap || "";
      lbCap.textContent = cap || "";
      lb.hidden = false;
      lb.removeAttribute("aria-hidden");
      bodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      trigger.setAttribute("aria-expanded", "true");
      window.requestAnimationFrame(function () {
        lb.classList.add("open");
        lbClose.focus();
      });
    }

    function closeLB() {
      if (lb.hidden) return;
      var returnTo = lbTrigger;
      lb.classList.remove("open");
      lb.setAttribute("aria-hidden", "true");
      document.body.style.overflow = bodyOverflow;
      if (returnTo) {
        returnTo.setAttribute("aria-expanded", "false");
        if (returnTo.isConnected) returnTo.focus();
      }
      lbTrigger = null;
      closeTimer = window.setTimeout(function () {
        if (!lb.classList.contains("open")) {
          lb.hidden = true;
          lbImg.removeAttribute("src");
          lbImg.alt = "";
        }
      }, 400);
    }

    zoomFrames.forEach(function (frame) {
      var img = frame.querySelector("img");
      var cap = frame.getAttribute("data-cap") || img.getAttribute("alt") || "";
      frame.setAttribute("tabindex", "0");
      frame.setAttribute("role", "button");
      frame.setAttribute("aria-haspopup", "dialog");
      frame.setAttribute("aria-expanded", "false");
      frame.setAttribute("aria-label", "Enlarge figure: " + cap);
      function trigger() { openLB(img.currentSrc || img.src, cap, frame); }
      frame.addEventListener("click", trigger);
      frame.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); trigger(); }
      });
    });

    lb.addEventListener("click", function (e) {
      if (e.target === lb || e.target.closest(".lb__close")) closeLB();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && lb.classList.contains("open")) { e.preventDefault(); closeLB(); }
      if (e.key === "Tab" && lb.classList.contains("open")) {
        e.preventDefault();
        lbClose.focus();
      }
    });
  }

  /* Header that follows the scroll: is-stuck once the page moves. On phones the nav sits on a
     second row, so the header also slides up by the wordmark row and only the nav row stays. */
  var stickyHeader = document.querySelector(".cut-site .editorial-header");
  if (stickyHeader) {
    var headerNav = stickyHeader.querySelector(".editorial-nav");
    var measureHeader = function () {
      var shift = headerNav && headerNav.offsetTop > 20 ? headerNav.offsetTop : 0;
      stickyHeader.style.setProperty("--cut-head-shift", shift + "px");
      document.body.style.setProperty("--cut-stuck-h", (stickyHeader.offsetHeight - shift) + "px");
    };
    var headerStuck = null;
    var updateHeader = function () {
      var next = window.scrollY > 8;
      if (next !== headerStuck) {
        headerStuck = next;
        stickyHeader.classList.toggle("is-stuck", next);
      }
    };
    measureHeader();
    updateHeader();
    window.addEventListener("scroll", updateHeader, { passive: true });
    window.addEventListener("resize", measureHeader);
    window.addEventListener("load", measureHeader);
  }

})();
