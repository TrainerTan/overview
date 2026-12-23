/* Hotspot tracker: theme toggle, tag/category/date filters, search and day grouping. */
(function () {
  "use strict";

  const root = document.documentElement;
  const config = window.SITE_HUB || { profile: {} };
  const profile = config.profile || {};
  const data = window.TRENDS_DATA && typeof window.TRENDS_DATA === "object" ? window.TRENDS_DATA : null;

  /* ---------------- Theme ---------------- */
  const themeToggle = document.querySelector(".theme-toggle");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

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
    if (el && text != null) el.textContent = text;
  }

  function formatNumber(value) {
    const n = Number(value) || 0;
    return n.toLocaleString("en-US");
  }

  /* ---------------- Data ---------------- */
  const items = data && Array.isArray(data.items) ? data.items : [];
  const days = data && Array.isArray(data.days) ? data.days : [];
  const categories = data && Array.isArray(data.categories) ? data.categories : [];
  const tags = data && Array.isArray(data.tags) ? data.tags : [];
  const categoryMap = new Map(categories.map(function (c) { return [c.id, c]; }));
  const tagMap = new Map(tags.map(function (t) { return [t.id, t]; }));
  const dayMap = new Map(days.map(function (d) { return [d.date, d]; }));
  const retentionDays = data && Number(data.retentionDays) > 0 ? Number(data.retentionDays) : 30;

  /* ---------------- Profile ---------------- */
  setText("brand-name", profile.name);
  setText("footer-name", profile.name);

  /* ---------------- Elements ---------------- */
  const categoryBar = document.getElementById("category-filter");
  const tagBar = document.getElementById("tag-filter");
  const dateSelect = document.getElementById("date-filter");
  const searchInput = document.getElementById("trend-search");
  const resultCount = document.getElementById("result-count");
  const listEl = document.getElementById("trend-list");
  const emptyState = document.getElementById("trend-empty");
  const emptyTitle = document.getElementById("empty-title");
  const emptyDesc = document.getElementById("empty-desc");
  const resetBtn = document.getElementById("reset-filters");
  const emptyResetBtn = document.getElementById("empty-reset");
  const latestDigestLink = document.getElementById("latest-digest");
  const latestDigestLabel = document.getElementById("latest-digest-label");

  /* ---------------- State ---------------- */
  function readInitialState() {
    const next = { category: "all", tag: "all", date: "all", query: "" };
    try {
      const params = new URLSearchParams(window.location.search);
      const category = params.get("category");
      const tag = params.get("tag");
      const date = params.get("date");
      if (category && categoryMap.has(category)) next.category = category;
      if (tag && tagMap.has(tag)) next.tag = tag;
      if (date && dayMap.has(date)) next.date = date;
      next.query = params.get("q") || "";
    } catch (_) {
      /* ignore malformed URL */
    }
    return next;
  }

  const state = readInitialState();

  function syncUrl() {
    try {
      const params = new URLSearchParams();
      if (state.category !== "all") params.set("category", state.category);
      if (state.tag !== "all") params.set("tag", state.tag);
      if (state.date !== "all") params.set("date", state.date);
      if (state.query.trim()) params.set("q", state.query.trim());
      const query = params.toString();
      const nextUrl = query ? "?" + query + window.location.hash : window.location.pathname + window.location.hash;
      window.history.replaceState(null, "", nextUrl);
    } catch (_) {
      /* ignore */
    }
  }

  /* ---------------- Summary ---------------- */
  setText("window-days", String(retentionDays));
  setText("stat-items", formatNumber(items.length));
  setText("stat-days", String(days.length));
  setText("stat-categories", String(categories.filter(function (c) { return (c.count || 0) > 0; }).length));
  setText("stat-tags", String(tags.length));
  if (data && data.window) setText("stat-window", data.window.start + " ~ " + data.window.end);
  else setText("stat-window", "—");

  const latestDay = days[0];
  if (latestDay && latestDigestLink) {
    const digestHref = /^digests\/\d{4}-\d{2}-\d{2}\.md$/.test(latestDay.digest || "")
      ? latestDay.digest
      : "digests/" + latestDay.date + ".md";
    latestDigestLink.href = digestHref;
    if (latestDigestLabel) latestDigestLabel.textContent = "查看最新日报 · " + latestDay.date;
  }
  if (latestDigestLink) latestDigestLink.setAttribute("title", "日报来自 digests/ 目录");

  /* ---------------- Filters ---------------- */
  function renderCategoryFilters() {
    if (!categoryBar) return;
    const buttons = [
      '<button type="button" class="filter-pill' + (state.category === "all" ? " is-active" : "") + '"' +
        ' data-category="all" aria-pressed="' + (state.category === "all") + '">全部' +
        '<span class="pill-count">' + formatNumber(items.length) + "</span></button>"
    ];
    categories.forEach(function (cat) {
      const active = state.category === cat.id;
      buttons.push(
        '<button type="button" class="filter-pill' + (active ? " is-active" : "") + '"' +
          ' data-category="' + escapeHtml(cat.id) + '" aria-pressed="' + active + '">' +
          escapeHtml(cat.label) +
          '<span class="pill-count">' + formatNumber(cat.count) + "</span></button>"
      );
    });
    categoryBar.innerHTML = buttons.join("");
  }

  function renderTagFilters() {
    if (!tagBar) return;
    if (!tags.length) {
      tagBar.innerHTML = '<span class="filter-empty">暂无标签</span>';
      return;
    }
    const buttons = [
      '<button type="button" class="filter-pill' + (state.tag === "all" ? " is-active" : "") + '"' +
        ' data-tag="all" aria-pressed="' + (state.tag === "all") + '">全部标签</button>'
    ];
    tags.forEach(function (tag) {
      const active = state.tag === tag.id;
      buttons.push(
        '<button type="button" class="filter-pill' + (active ? " is-active" : "") + '"' +
          ' data-tag="' + escapeHtml(tag.id) + '" aria-pressed="' + active + '">#' +
          escapeHtml(tag.label) +
          '<span class="pill-count">' + formatNumber(tag.count) + "</span></button>"
      );
    });
    tagBar.innerHTML = buttons.join("");
  }

  function renderDateOptions() {
    if (!dateSelect) return;
    const options = ['<option value="all">全部日期</option>'];
    days.forEach(function (day) {
      options.push(
        '<option value="' + escapeHtml(day.date) + '">' + escapeHtml(day.date) +
          "（" + formatNumber(day.itemCount) + " 条）</option>"
      );
    });
    dateSelect.innerHTML = options.join("");
    dateSelect.value = state.date;
  }

  /* ---------------- Card & list rendering ---------------- */
  function filteredItems() {
    const q = state.query.trim().toLowerCase();
    return items.filter(function (item) {
      if (state.category !== "all" && item.category !== state.category) return false;
      if (state.tag !== "all" && (item.tags || []).indexOf(state.tag) === -1) return false;
      if (state.date !== "all" && item.date !== state.date) return false;
      if (!q) return true;
      const category = categoryMap.get(item.category);
      const tagText = (item.tags || []).map(function (id) {
        const tag = tagMap.get(id);
        return (tag ? tag.label : "") + " " + id;
      }).join(" ");
      const haystack = [
        item.title,
        item.summary,
        item.meta,
        item.sourceLabel,
        item.source,
        item.date,
        category ? category.label : "",
        tagText
      ].join(" ").toLowerCase();
      return haystack.indexOf(q) !== -1;
    });
  }

  function renderCard(item) {
    const category = categoryMap.get(item.category) || { id: item.category, label: item.category || "其他" };
    const url = safeUrl(item.url);
    const title = escapeHtml(item.title || "未命名热点");
    const titleHtml = url
      ? '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' + title +
        '<span class="ext-arrow" aria-hidden="true"> ↗</span></a>'
      : title;
    const tagsHtml = (item.tags || []).map(function (id) {
      const tag = tagMap.get(id) || { id: id, label: id };
      const active = state.tag === id;
      return (
        '<button type="button" class="hotspot-tag' + (active ? " is-active" : "") + '"' +
          ' data-tag="' + escapeHtml(id) + '" aria-pressed="' + active + '"' +
          ' aria-label="按标签筛选：' + escapeHtml(tag.label) + '">#' + escapeHtml(tag.label) + "</button>"
      );
    }).join("");

    return (
      '<article class="card hotspot-card" data-category="' + escapeHtml(item.category || "") + '"' +
        ' data-source="' + escapeHtml(item.source || "") + '">' +
        '<div class="hotspot-top">' +
          '<span class="cat-badge" data-cat="' + escapeHtml(category.id) + '">' + escapeHtml(category.label) + "</span>" +
          '<span class="source-badge">' + escapeHtml(item.sourceLabel || item.source || "") + "</span>" +
          '<time class="hotspot-date" datetime="' + escapeHtml(item.date || "") + '">' + escapeHtml(item.date || "") + "</time>" +
        "</div>" +
        '<h3 class="hotspot-title">' + titleHtml + "</h3>" +
        (item.summary ? '<p class="hotspot-summary">' + escapeHtml(item.summary) + "</p>" : "") +
        (item.meta ? '<p class="hotspot-meta">' + escapeHtml(item.meta) + "</p>" : "") +
        (tagsHtml ? '<div class="hotspot-tags">' + tagsHtml + "</div>" : "") +
      "</article>"
    );
  }

  function dayDigestHref(date, day) {
    if (day && /^digests\/\d{4}-\d{2}-\d{2}\.md$/.test(day.digest || "")) return day.digest;
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? "digests/" + date + ".md" : "digests/README.md";
  }

  function render() {
    const filtered = filteredItems();
    if (resultCount) {
      resultCount.textContent = items.length
        ? "显示 " + formatNumber(filtered.length) + " / " + formatNumber(items.length) + " 条热点"
        : "暂无热点数据";
    }
    if (!listEl) return;

    if (!filtered.length) {
      listEl.innerHTML = "";
      if (emptyState) emptyState.hidden = false;
      if (emptyTitle) emptyTitle.textContent = items.length ? "没有找到匹配的热点" : "暂无热点数据";
      if (emptyDesc) {
        emptyDesc.textContent = items.length
          ? "换个关键词，或者清除当前的分类 / 标签 / 日期筛选。"
          : "请先运行采集脚本生成 digests/trends-data.js，或稍后等待每日 workflow 更新。";
      }
      return;
    }

    if (emptyState) emptyState.hidden = true;
    const grouped = new Map();
    filtered.forEach(function (item) {
      const key = item.date || "未知日期";
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(item);
    });
    const orderedDates = Array.from(grouped.keys()).sort().reverse();

    listEl.innerHTML = orderedDates.map(function (date) {
      const dayItems = grouped.get(date);
      const day = dayMap.get(date);
      const safeId = /^\d{4}-\d{2}-\d{2}$/.test(date) ? "day-" + date : "day-unknown";
      return (
        '<section class="hotspot-day" aria-labelledby="' + safeId + '">' +
          '<div class="hotspot-day-head">' +
            "<h3>" + escapeHtml(date) + '<span class="day-count">' + formatNumber(dayItems.length) + " 条</span></h3>" +
            '<a class="day-link" href="' + escapeHtml(dayDigestHref(date, day)) + '">查看当日日报 →</a>' +
          "</div>" +
          '<div class="hotspot-grid">' + dayItems.map(renderCard).join("") + "</div>" +
        "</section>"
      );
    }).join("");
  }

  /* ---------------- Events ---------------- */
  function resetFilters(focusSearch) {
    state.category = "all";
    state.tag = "all";
    state.date = "all";
    state.query = "";
    if (searchInput) searchInput.value = "";
    if (dateSelect) dateSelect.value = "all";
    renderCategoryFilters();
    renderTagFilters();
    render();
    syncUrl();
    if (focusSearch && searchInput) searchInput.focus();
  }

  if (categoryBar) {
    categoryBar.addEventListener("click", function (event) {
      const btn = event.target.closest(".filter-pill");
      if (!btn) return;
      state.category = btn.getAttribute("data-category") || "all";
      renderCategoryFilters();
      render();
      syncUrl();
    });
  }

  if (tagBar) {
    tagBar.addEventListener("click", function (event) {
      const btn = event.target.closest(".filter-pill");
      if (!btn) return;
      state.tag = btn.getAttribute("data-tag") || "all";
      renderTagFilters();
      render();
      syncUrl();
    });
  }

  if (dateSelect) {
    dateSelect.addEventListener("change", function () {
      state.date = dateSelect.value || "all";
      render();
      syncUrl();
    });
  }

  if (searchInput) {
    searchInput.value = state.query;
    searchInput.addEventListener("input", function () {
      state.query = searchInput.value;
      render();
      syncUrl();
    });
  }

  if (listEl) {
    listEl.addEventListener("click", function (event) {
      const btn = event.target.closest(".hotspot-tag");
      if (!btn) return;
      const tag = btn.getAttribute("data-tag") || "all";
      state.tag = state.tag === tag ? "all" : tag;
      renderTagFilters();
      render();
      syncUrl();
      const target = document.getElementById("hotspots");
      if (target) {
        target.scrollIntoView({
          behavior: prefersReducedMotion.matches ? "auto" : "smooth",
          block: "start"
        });
      }
    });
  }

  if (resetBtn) resetBtn.addEventListener("click", function () { resetFilters(true); });
  if (emptyResetBtn) emptyResetBtn.addEventListener("click", function () { resetFilters(true); });

  document.addEventListener("keydown", function (event) {
    if (!searchInput) return;
    const tag = (event.target && event.target.tagName) || "";
    const typing = tag === "INPUT" || tag === "TEXTAREA" || (event.target && event.target.isContentEditable);
    if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      searchInput.focus();
    } else if (event.key === "Escape" && document.activeElement === searchInput) {
      state.query = "";
      searchInput.value = "";
      render();
      syncUrl();
      searchInput.blur();
    }
  });

  /* ---------------- Init ---------------- */
  renderCategoryFilters();
  renderTagFilters();
  renderDateOptions();
  render();
})();
