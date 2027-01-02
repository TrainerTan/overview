/* Skill library: theme toggle, category filter, category intro and skill cards. */
(function () {
  "use strict";

  const root = document.documentElement;
  const site = window.SITE_HUB || { profile: {} };
  const profile = site.profile || {};
  const data = window.SKILLS_HUB && typeof window.SKILLS_HUB === "object" ? window.SKILLS_HUB : {};
  const repo = data.repo || {};
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const skills = Array.isArray(data.skills) ? data.skills : [];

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
    if (el && text != null) el.textContent = text;
  }

  function setHref(id, url) {
    const el = document.getElementById(id);
    const safe = safeUrl(url);
    if (el && safe) el.href = safe;
  }

  /* ---------------- Profile & repo ---------------- */
  setText("brand-name", profile.name);
  setText("footer-name", profile.name);
  setHref("repo-link", repo.url || "https://github.com/TrainerTan/jasper-skills");
  setHref("readme-link", repo.readme || "https://github.com/TrainerTan/jasper-skills#readme");
  setHref("header-github", repo.url || "https://github.com/TrainerTan/jasper-skills");
  setText("hero-desc", repo.intro);

  const categoryMap = new Map(categories.map(function (c) { return [c.id, c]; }));
  function skillsIn(categoryId) {
    return skills.filter(function (s) { return s.category === categoryId; });
  }

  setText("stat-skills", String(skills.length));
  const usedCategories = categories.filter(function (c) { return skillsIn(c.id).length > 0; });
  setText("stat-categories", String(usedCategories.length || categories.length));

  /* ---------------- State ---------------- */
  const filterBar = document.getElementById("category-filter");
  const categoryGrid = document.getElementById("category-grid");
  const skillList = document.getElementById("skill-list");
  const resultCount = document.getElementById("result-count");
  const emptyState = document.getElementById("skill-empty");
  const resetBtn = document.getElementById("reset-filter");

  let activeCategory = "all";
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("category");
    if (fromUrl && categoryMap.has(fromUrl)) activeCategory = fromUrl;
  } catch (_) {
    /* ignore malformed URL */
  }

  function syncUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (activeCategory === "all") params.delete("category");
      else params.set("category", activeCategory);
      const query = params.toString();
      const nextUrl = query ? "?" + query + window.location.hash : window.location.pathname + window.location.hash;
      window.history.replaceState(null, "", nextUrl);
    } catch (_) {
      /* ignore */
    }
  }

  /* ---------------- Category filter ---------------- */
  function renderFilters() {
    if (!filterBar) return;
    const pills = [{ id: "all", label: "全部" }].concat(categories);
    filterBar.innerHTML = pills.map(function (cat) {
      const active = cat.id === activeCategory;
      const count = cat.id === "all" ? skills.length : skillsIn(cat.id).length;
      return (
        '<button type="button" class="filter-pill' + (active ? " is-active" : "") + '"' +
        ' data-category="' + escapeHtml(cat.id) + '" aria-pressed="' + active + '">' +
        escapeHtml(cat.label) +
        ' <span class="pill-count">' + count + "</span></button>"
      );
    }).join("");
  }

  /* ---------------- Category intro cards ---------------- */
  function renderCategoryGrid() {
    if (!categoryGrid) return;
    if (!categories.length) {
      categoryGrid.innerHTML = '<p class="skill-empty">还没有配置技能分类。</p>';
      return;
    }
    categoryGrid.innerHTML = categories.map(function (cat, index) {
      const count = skillsIn(cat.id).length;
      const active = cat.id === activeCategory;
      const action = active && activeCategory !== "all"
        ? "正在查看该分类"
        : count ? "查看技能" : "筹备中";
      return (
        '<button type="button" class="card category-card' + (active ? " is-active" : "") + '"' +
        ' data-category="' + escapeHtml(cat.id) + '" data-cat="' + escapeHtml(cat.id) + '"' +
        ' aria-pressed="' + active + '" style="--i:' + index + '">' +
          '<span class="category-card-top">' +
            '<span class="category-icon" aria-hidden="true">' + escapeHtml(cat.icon || "◆") + "</span>" +
            '<span class="category-count">' + count + " 个技能</span>" +
          "</span>" +
          "<h3>" + escapeHtml(cat.label) + "</h3>" +
          "<p>" + escapeHtml(cat.description || "") + "</p>" +
          '<span class="category-card-action">' +
            "<span>" + action + "</span>" +
            '<span class="category-arrow" aria-hidden="true">→</span>' +
          "</span>" +
        "</button>"
      );
    }).join("");
  }

  /* ---------------- Skill cards ---------------- */
  function pillList(values, className) {
    const list = Array.isArray(values) ? values : [];
    if (!list.length) return "";
    return '<div class="' + className + '">' + list.map(function (value) {
      return '<span class="' + (className === "tag-row" ? "tag" : "hotspot-tag") + '">' + escapeHtml(value) + "</span>";
    }).join("") + "</div>";
  }

  function renderSkillCard(skill, index) {
    const name = escapeHtml(skill.name || skill.id || "unknown-skill");
    const title = escapeHtml(skill.title || skill.name || "未命名技能");
    const summary = escapeHtml(skill.summary || skill.description || "");
    const description = escapeHtml(skill.description || "");
    const icon = escapeHtml(skill.icon || "🧩");
    const category = categoryMap.get(skill.category);
    const categoryLabel = category ? escapeHtml(category.label) : "";
    const version = skill.version ? '<span class="skill-version">v' + escapeHtml(skill.version) + "</span>" : "";
    const url = safeUrl(skill.url);
    const skillFile = safeUrl(skill.skillFile);
    const highlights = Array.isArray(skill.highlights) ? skill.highlights : [];
    const deps = (Array.isArray(skill.dependencies) ? skill.dependencies : []).slice();
    (Array.isArray(skill.optionalDependencies) ? skill.optionalDependencies : []).forEach(function (dep) {
      deps.push(dep + "（可选）");
    });
    const triggers = Array.isArray(skill.triggers) ? skill.triggers : [];
    const outputs = Array.isArray(skill.outputs) ? skill.outputs : [];
    const tags = Array.isArray(skill.tags) ? skill.tags : [];

    const highlightsHtml = highlights.length
      ? '<ul class="skill-highlights">' + highlights.map(function (item) {
          return "<li>" + escapeHtml(item) + "</li>";
        }).join("") + "</ul>"
      : "";

    const metaRows = [];
    if (categoryLabel) {
      metaRows.push(
        '<div class="skill-meta-row"><dt>分类</dt><dd><span class="cat-badge" data-cat="' +
        escapeHtml(skill.category) + '">' + categoryLabel + "</span></dd></div>"
      );
    }
    if (deps.length) {
      metaRows.push(
        '<div class="skill-meta-row"><dt>运行时依赖</dt><dd>' + deps.map(function (dep) {
          return '<span class="dep-chip">' + escapeHtml(dep) + "</span>";
        }).join("") + "</dd></div>"
      );
    }
    if (triggers.length) {
      metaRows.push(
        '<div class="skill-meta-row"><dt>触发示例</dt><dd class="skill-trigger-list">' + triggers.map(function (t) {
          return '<span class="skill-trigger">“' + escapeHtml(t) + '”</span>';
        }).join("") + "</dd></div>"
      );
    }
    if (outputs.length) {
      metaRows.push(
        '<div class="skill-meta-row"><dt>主要产物</dt><dd>' + outputs.map(function (o) {
          return '<span class="tag">' + escapeHtml(o) + "</span>";
        }).join("") + "</dd></div>"
      );
    }
    if (skill.notFor) {
      metaRows.push(
        '<div class="skill-meta-row"><dt>不适用</dt><dd class="skill-meta-text">' + escapeHtml(skill.notFor) + "</dd></div>"
      );
    }

    const cardTop =
      '<div class="skill-card-head">' +
        '<span class="skill-icon" aria-hidden="true">' + icon + "</span>" +
        '<span class="skill-card-heading">' +
          '<span class="skill-title-row">' +
            "<h4>" + title + "</h4>" +
            version +
          "</span>" +
          '<span class="skill-id">' + name + "</span>" +
        "</span>" +
        '<span class="skill-card-badges">' +
          (url ? '<a class="skill-arrow" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer" aria-label="查看 ' + name + ' 源码目录">↗</a>' : "") +
        "</span>" +
      "</div>";

    const mainCol =
      '<div class="skill-main">' +
        '<p class="skill-summary">' + summary + "</p>" +
        (description && description !== summary ? '<p class="skill-desc">' + description + "</p>" : "") +
        highlightsHtml +
        pillList(tags, "tag-row") +
      "</div>";

    const sideCol =
      '<aside class="skill-side">' +
        '<dl class="skill-meta">' + metaRows.join("") + "</dl>" +
        '<div class="skill-links">' +
          (url ? '<a class="skill-link skill-link-primary" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">查看源码目录 <span aria-hidden="true">→</span></a>' : "") +
          (skillFile ? '<a class="skill-link" href="' + escapeHtml(skillFile) + '" target="_blank" rel="noopener noreferrer">阅读 SKILL.md</a>' : "") +
        "</div>" +
      "</aside>";

    return (
      '<article class="card skill-card" data-cat="' + escapeHtml(skill.category) + '" style="--i:' + index + '">' +
        cardTop +
        '<div class="skill-card-body">' + mainCol + sideCol + "</div>" +
      "</article>"
    );
  }

  function renderSkills() {
    if (!skillList) return;
    const visibleCategories = categories.filter(function (cat) {
      if (activeCategory === "all") return skillsIn(cat.id).length > 0;
      return cat.id === activeCategory;
    });
    let totalVisible = 0;

    const blocks = visibleCategories.map(function (cat) {
      const list = skillsIn(cat.id);
      totalVisible += list.length;
      const grid = list.length
        ? '<div class="skill-grid">' + list.map(renderSkillCard).join("") + "</div>"
        : '<div class="skill-placeholder card">这个分类暂时还没有收录技能，后续会陆续补充。</div>';
      return (
        '<section class="skill-category-block" aria-label="' + escapeHtml(cat.label) + '">' +
          '<div class="skill-category-head">' +
            '<span class="site-icon" aria-hidden="true">' + escapeHtml(cat.icon || "◆") + "</span>" +
            '<div class="skill-category-info">' +
              '<div class="skill-category-title-row">' +
                "<h3>" + escapeHtml(cat.label) + "</h3>" +
                '<span class="pill-count">' + list.length + " 个技能</span>" +
              "</div>" +
              "<p>" + escapeHtml(cat.description || "") + "</p>" +
            "</div>" +
          "</div>" +
          grid +
        "</section>"
      );
    }).join("");

    skillList.innerHTML = blocks;
    if (resultCount) {
      resultCount.textContent =
        "显示 " + totalVisible + " / " + skills.length + " 个技能";
    }
    if (emptyState) emptyState.hidden = totalVisible !== 0;
    if (skillList) skillList.hidden = totalVisible === 0;
  }

  function renderAll() {
    renderFilters();
    renderCategoryGrid();
    renderSkills();
    syncUrl();
  }

  /* ---------------- Copy code buttons ---------------- */
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        if (ok) resolve();
        else reject(new Error("copy failed"));
      } catch (error) {
        reject(error);
      }
    });
  }

  document.addEventListener("click", function (event) {
    const btn = event.target.closest(".copy-btn");
    if (!btn) return;
    const text = btn.getAttribute("data-copy") || "";
    if (!text) return;
    copyText(text).then(function () {
      const original = btn.getAttribute("data-label") || btn.textContent;
      btn.setAttribute("data-label", original);
      btn.textContent = "已复制";
      btn.classList.add("is-copied");
      window.setTimeout(function () {
        btn.textContent = original;
        btn.classList.remove("is-copied");
      }, 1600);
    }).catch(function () {
      btn.textContent = "复制失败";
      window.setTimeout(function () {
        btn.textContent = "复制";
      }, 1600);
    });
  });

  function setCategory(id) {
    activeCategory = id && (id === "all" || categoryMap.has(id)) ? id : "all";
    renderAll();
  }

  if (filterBar) {
    filterBar.addEventListener("click", function (event) {
      const btn = event.target.closest(".filter-pill");
      if (!btn) return;
      setCategory(btn.getAttribute("data-category") || "all");
    });
  }

  if (categoryGrid) {
    categoryGrid.addEventListener("click", function (event) {
      const card = event.target.closest(".category-card");
      if (!card) return;
      const id = card.getAttribute("data-category") || "all";
      setCategory(activeCategory === id ? "all" : id);
      const skillsSection = document.getElementById("skills");
      if (skillsSection && activeCategory !== "all") {
        skillsSection.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      }
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", function () {
      setCategory("all");
    });
  }

  renderAll();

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
