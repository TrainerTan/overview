/* Overview hub: theme toggle, site directory rendering, search & filter. */
(function () {
  "use strict";

  const root = document.documentElement;
  const config = window.SITE_HUB || { profile: {}, categories: [], sites: [] };
  const profile = config.profile || {};
  const categories = Array.isArray(config.categories) ? config.categories : [];
  const sites = Array.isArray(config.sites) ? config.sites : [];

  /* ---------------- Theme ---------------- */
  const themeToggle = document.querySelector(".theme-toggle");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

  function readStoredTheme() {
    try {
      return localStorage.getItem("theme");
    } catch (_) {
      return null;
    }
  }

  function applyTheme(theme) {
    root.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#09090b" : "#ffffff");
    if (themeToggle) {
      themeToggle.setAttribute("aria-label", theme === "dark" ? "切换浅色模式" : "切换深色模式");
    }
  }

  const storedTheme = readStoredTheme();
  applyTheme(storedTheme === "light" || storedTheme === "dark" ? storedTheme : prefersDark.matches ? "dark" : "light");

  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
      try {
        localStorage.setItem("theme", next);
      } catch (_) {
        /* ignore */
      }
    });
  }

  prefersDark.addEventListener("change", function (event) {
    if (!readStoredTheme()) applyTheme(event.matches ? "dark" : "light");
  });

  /* ---------------- Helpers ---------------- */
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    const raw = String(url || "").trim();
    return /^https?:\/\//i.test(raw) ? raw : "";
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el && text) el.textContent = text;
  }

  function categoryLabel(id) {
    const item = categories.find(function (c) { return c.id === id; });
    return item ? item.label : "";
  }

  /* ---------------- Profile ---------------- */
  setText("brand-name", profile.name);
  setText("footer-name", profile.name);
  setText("hero-title-text", profile.title);
  setText("hero-subtitle", profile.subtitle);
  setText("hero-desc", profile.description);
  setText("stat-sites", String(sites.length));

  const realCategories = categories.filter(function (c) { return c.id !== "all"; });
  const usedCategories = new Set(sites.map(function (s) { return s.category; }));
  setText("stat-categories", String(realCategories.filter(function (c) { return usedCategories.has(c.id); }).length || realCategories.length));

  const skillHub = window.SKILLS_HUB && typeof window.SKILLS_HUB === "object" ? window.SKILLS_HUB : {};
  const skillTotal = Array.isArray(skillHub.skills) ? skillHub.skills.length : 0;
  setText("nav-skill-count", String(skillTotal));
  setText("hero-skill-count", String(skillTotal));

  if (profile.github) {
    const gh = safeUrl(profile.github);
    if (gh) {
      ["header-github", "contact-github"].forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.href = gh;
      });
    }
  }
  if (profile.email) {
    const emailEl = document.getElementById("contact-email");
    if (emailEl) emailEl.href = "mailto:" + String(profile.email).replace(/"/g, "");
  }
  if (profile.siteTitle) document.title = profile.siteTitle;
  else if (profile.name) document.title = profile.name + " · 站点总览";

  /* ---------------- Directory ---------------- */
  const grid = document.getElementById("site-grid");
  const filterBar = document.getElementById("filter-bar");
  const searchInput = document.getElementById("site-search");
  const resultCount = document.getElementById("result-count");
  const emptyState = document.getElementById("empty-state");
  const resetBtn = document.getElementById("reset-filters");

  let activeCategory = "all";
  let query = "";

  function renderFilters() {
    if (!filterBar) return;
    filterBar.innerHTML = categories.map(function (cat) {
      const active = cat.id === activeCategory;
      return (
        '<button type="button" class="filter-pill' + (active ? " is-active" : "") + '"' +
        ' data-category="' + escapeHtml(cat.id) + '" aria-pressed="' + active + '">' +
        escapeHtml(cat.label) + "</button>"
      );
    }).join("");
  }

  function renderCard(site, index) {
    const title = escapeHtml(site.title || "未命名站点");
    const description = escapeHtml(site.description || "");
    const catLabel = escapeHtml(categoryLabel(site.category));
    const icon = escapeHtml(site.icon || (site.title || "?").trim().charAt(0).toUpperCase());
    const tags = Array.isArray(site.tags) ? site.tags : [];
    const tagsHtml = tags.length
      ? '<div class="site-tags">' + tags.map(function (t) {
          return '<span class="tag">' + escapeHtml(t) + "</span>";
        }).join("") + "</div>"
      : "";
    const isSoon = site.status === "soon";
    const url = isSoon ? "" : safeUrl(site.url);
    const featured = site.featured && !isSoon ? " is-featured" : "";
    const stateClass = isSoon ? " is-soon" : "";
    const badge = isSoon ? '<span class="site-badge">即将上线</span>' : "";
    const top =
      '<div class="site-card-top">' +
        '<span class="site-icon" aria-hidden="true">' + icon + "</span>" +
        '<span class="site-card-right">' + badge +
          (isSoon ? "" : '<span class="site-arrow" aria-hidden="true">↗</span>') +
        "</span>" +
      "</div>";
    const body =
      (catLabel ? '<span class="site-category">' + catLabel + "</span>" : "") +
      "<h3>" + title + "</h3>" +
      (description ? "<p>" + description + "</p>" : "") +
      tagsHtml;
    const style = ' style="--i:' + index + '"';

    if (isSoon || !url) {
      return '<div class="card site-card' + stateClass + featured + '"' + style +
        (isSoon ? ' aria-disabled="true"' : "") + ">" + top + body + "</div>";
    }
    return '<a class="card site-card' + stateClass + featured + '"' + style +
      ' href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' +
      top + body + "</a>";
  }

  function renderSites() {
    if (!grid) return;
    const q = query.trim().toLowerCase();
    const filtered = sites.filter(function (site) {
      if (activeCategory !== "all" && site.category !== activeCategory) return false;
      if (!q) return true;
      const haystack = [
        site.title,
        site.description,
        categoryLabel(site.category),
        Array.isArray(site.tags) ? site.tags.join(" ") : ""
      ].join(" ").toLowerCase();
      return haystack.indexOf(q) !== -1;
    });

    grid.innerHTML = filtered.map(renderCard).join("");
    if (resultCount) {
      resultCount.textContent = "显示 " + filtered.length + " / " + sites.length + " 个站点";
    }
    if (emptyState) emptyState.hidden = filtered.length !== 0;
  }

  if (filterBar) {
    filterBar.addEventListener("click", function (event) {
      const btn = event.target.closest(".filter-pill");
      if (!btn) return;
      activeCategory = btn.getAttribute("data-category") || "all";
      renderFilters();
      renderSites();
    });
  }

  if (searchInput) {
    searchInput.addEventListener("input", function () {
      query = searchInput.value;
      renderSites();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", function () {
      activeCategory = "all";
      query = "";
      if (searchInput) searchInput.value = "";
      renderFilters();
      renderSites();
      if (searchInput) searchInput.focus();
    });
  }

  document.addEventListener("keydown", function (event) {
    if (!searchInput) return;
    const tag = (event.target && event.target.tagName) || "";
    const typing = tag === "INPUT" || tag === "TEXTAREA" || (event.target && event.target.isContentEditable);
    if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      searchInput.focus();
    } else if (event.key === "Escape" && document.activeElement === searchInput) {
      query = "";
      searchInput.value = "";
      renderSites();
      searchInput.blur();
    }
  });

  renderFilters();
  renderSites();

  /* ---------------- Scroll reveal ---------------- */
  const revealItems = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: "0px 0px -20px 0px" }
    );
    revealItems.forEach(function (item) { observer.observe(item); });
  } else {
    revealItems.forEach(function (item) { item.classList.add("is-visible"); });
  }
})();
