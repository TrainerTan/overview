/* Focus tracker: theme toggle and rendering for focus sites' updates. */
(function () {
  "use strict";

  const root = document.documentElement;
  const site = window.SITE_HUB || { profile: {} };
  const profile = site.profile || {};
  const data = window.FOCUS_DATA && typeof window.FOCUS_DATA === "object" ? window.FOCUS_DATA : null;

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

  function formatNumber(value) {
    return (Number(value) || 0).toLocaleString("en-US");
  }

  function formatDate(value) {
    const raw = String(value || "");
    return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : raw ? raw.slice(0, 16) : "—";
  }

  function formatDateTime(value) {
    const raw = String(value || "");
    if (!raw) return "—";
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return raw.slice(0, 16);
    return date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  }

  function link(url, label, className) {
    const safe = safeUrl(url);
    if (!safe) return escapeHtml(label);
    return (
      '<a' + (className ? ' class="' + className + '"' : "") + ' href="' + escapeHtml(safe) +
      '" target="_blank" rel="noopener noreferrer">' + label + "</a>"
    );
  }

  /* ---------------- Profile ---------------- */
  setText("brand-name", profile.name);
  setText("footer-name", profile.name);

  if (!data) {
    setText("focus-updated", "暂无数据");
    return;
  }

  const aas = data.aaskills || {};
  const agentsllm = data.agentsllm || {};
  const diedong = data.diedong || {};
  const aasReleases = Array.isArray(aas.releases) ? aas.releases : [];
  const aasCommits = Array.isArray(aas.commits) ? aas.commits : [];
  const aasDocs = Array.isArray(aas.docsUpdated) ? aas.docsUpdated : [];
  const agentsllmItems = Array.isArray(agentsllm.items) ? agentsllm.items : [];
  const diedongKpis = Array.isArray(diedong.kpis) ? diedong.kpis : [];
  const diedongLatest = Array.isArray(diedong.latest) ? diedong.latest : [];
  const diedongSearch = diedong.search && Array.isArray(diedong.search.items) ? diedong.search.items : [];
  const diedongRising = Array.isArray(diedong.rising) ? diedong.rising : [];

  /* ---------------- Hero stats ---------------- */
  setText("focus-updated", formatDateTime(data.generatedAt));
  setText("stat-aas-version", aas.version ? "v" + aas.version : "—");
  setText("stat-aas-total", aas.total ? formatNumber(aas.total) : "—");
  setText("stat-diedong-total", diedong.totalProjects ? formatNumber(diedong.totalProjects) : "—");
  setText("stat-agentsllm", String(agentsllmItems.length));

  /* ---------------- Focus site cards ---------------- */
  function siteCard(config) {
    const statsHtml = config.stats.map(function (item) {
      return (
        '<div class="focus-site-stat"><span>' + escapeHtml(item.label) + "</span><strong>" +
        escapeHtml(item.value) + "</strong></div>"
      );
    }).join("");
    const actionsHtml = config.actions.map(function (action, index) {
      return link(
        action.url,
        escapeHtml(action.label) + ' <span aria-hidden="true">↗</span>',
        "focus-site-action" + (index === 0 ? " focus-site-action-primary" : "")
      );
    }).join("");
    return (
      '<article class="card focus-site-card reveal">' +
        '<div class="focus-site-head">' +
          '<span class="focus-site-icon" aria-hidden="true">' + escapeHtml(config.icon) + "</span>" +
          '<div class="focus-site-title-wrap">' +
            "<h3>" + escapeHtml(config.title) + "</h3>" +
            '<span class="focus-site-badge">重点关注</span>' +
          "</div>" +
        "</div>" +
        '<p class="focus-site-desc">' + escapeHtml(config.description) + "</p>" +
        '<div class="focus-site-stats">' + statsHtml + "</div>" +
        '<div class="focus-site-actions">' + actionsHtml + "</div>" +
      "</article>"
    );
  }

  function renderSites() {
    const el = document.getElementById("focus-sites");
    if (!el) return;
    const trending = agentsllmItems.filter(function (item) { return item.section === "trending"; }).length;
    const fresh = agentsllmItems.filter(function (item) { return item.section === "new"; }).length;
    const passed = agentsllmItems.filter(function (item) {
      return item.security && item.security.level === "passed";
    }).length;
    const dailyKpi = diedongKpis.find(function (item) {
      return /每日新增/.test(item.label || "");
    });

    el.innerHTML = [
      siteCard({
        icon: "🧠",
        title: "Agentic Awesome Skills (AAS)",
        description: "社区维护的开源 SKILL.md 技能库，配套 AAS Core CLI / MCP 与技能包；中文站提供目录、文档与版本日志。",
        stats: [
          { label: "当前版本", value: aas.version ? "v" + aas.version : "—" },
          { label: "技能总数", value: formatNumber(aas.total) },
          { label: "分类", value: String(aas.categoryCount || "—") },
          { label: "最近发布", value: formatDate(aas.latestRelease && aas.latestRelease.publishedAt) }
        ],
        actions: [
          { label: "访问 AAS 中文站", url: "https://aaskills.tech/zh-cn/" },
          { label: "GitHub 仓库", url: aas.repo || "https://github.com/sickn33/agentic-awesome-skills" },
          { label: "版本日志", url: aas.changelogUrl || "https://aaskills.tech/changelog/" }
        ]
      }),
      siteCard({
        icon: "🧭",
        title: "AgentsLLM",
        description: "AI Skills Marketplace，收录带安全扫描状态的开源 AI Agent Skills / MCP Servers，首页提供热门与本周新榜单。",
        stats: [
          { label: "收录动态", value: String(agentsllmItems.length) },
          { label: "热门 Skills", value: String(trending) },
          { label: "本周新", value: String(fresh) },
          { label: "安全通过", value: String(passed) }
        ],
        actions: [
          { label: "访问 AgentsLLM", url: "https://agentsllm.dev/" },
          { label: "查看技能热点", url: "trends.html?category=skill" }
        ]
      }),
      siteCard({
        icon: "🦋",
        title: "蝶动AI导航",
        description: "中文 AI 项目导航站，覆盖官网、GitHub 源码、定价、技术栈与 30 天星标趋势；重点跟踪「搜索知识」分类与星标飙升榜。",
        stats: [
          { label: "收录项目", value: diedong.totalProjects ? formatNumber(diedong.totalProjects) : "—" },
          { label: "技术分类", value: String(diedong.categoryCount || "—") },
          { label: "搜索知识", value: diedong.search && diedong.search.total ? formatNumber(diedong.search.total) : "—" },
          { label: "每日新增", value: (dailyKpi && dailyKpi.value) || "—" }
        ],
        actions: [
          { label: "打开搜索知识页", url: "https://www.diedong.com/search-ai/" },
          { label: "星标飙升榜", url: "https://www.diedong.com/rising/" },
          { label: "蝶动首页", url: diedong.url || "https://www.diedong.com/" }
        ]
      })
    ].join("");
  }

  /* ---------------- AAS releases ---------------- */
  function renderReleases() {
    const el = document.getElementById("aas-releases");
    if (!el) return;
    if (!aasReleases.length) {
      el.innerHTML = '<p class="focus-empty">暂无 AAS 发布数据。</p>';
      return;
    }
    el.innerHTML = aasReleases.map(function (release, index) {
      const skills = Array.isArray(release.newSkills) ? release.newSkills : [];
      const skillsHtml = skills.length
        ? '<div class="tag-row focus-skill-tags">' + skills.map(function (name) {
            return '<span class="tag">' + escapeHtml(name) + "</span>";
          }).join("") + "</div>"
        : "";
      const title = release.title || release.name || "";
      const version = release.version || "";
      return (
        '<article class="card focus-release-card' + (index === 0 ? " is-latest" : "") + '">' +
          '<div class="focus-release-head">' +
            '<span class="focus-release-version">v' + escapeHtml(version) + "</span>" +
            (index === 0 ? '<span class="focus-latest-badge">最新</span>' : "") +
            '<span class="focus-release-date">' + escapeHtml(formatDate(release.publishedAt)) + "</span>" +
          "</div>" +
          '<h4>' + escapeHtml(title) + "</h4>" +
          (release.summary ? '<p class="focus-release-summary">' + escapeHtml(release.summary) + "</p>" : "") +
          skillsHtml +
          '<div class="focus-release-foot">' + link(release.url, '查看 GitHub Release <span aria-hidden="true">↗</span>', "focus-inline-link") + "</div>" +
        "</article>"
      );
    }).join("");
  }

  /* ---------------- AAS catalog & checkpoints ---------------- */
  function renderCatalog() {
    const el = document.getElementById("aas-catalog");
    if (el) {
      const categories = Array.isArray(aas.categories) ? aas.categories : [];
      const maxCount = categories.reduce(function (max, item) { return Math.max(max, Number(item.count) || 0); }, 1);
      const risks = Array.isArray(aas.risks) ? aas.risks : [];
      const riskTotal = risks.reduce(function (sum, item) { return sum + (Number(item.count) || 0); }, 0) || 1;
      const categoriesHtml = categories.length
        ? '<div class="focus-cat-list">' + categories.map(function (item) {
            const count = Number(item.count) || 0;
            const pct = Math.max(2, Math.round((count / maxCount) * 100));
            return (
              '<div class="focus-cat-row">' +
                '<span class="focus-cat-label">' + escapeHtml(item.label) + "</span>" +
                '<span class="focus-cat-bar"><i style="width:' + pct + '%"></i></span>' +
                '<span class="focus-cat-count">' + formatNumber(count) + "</span>" +
              "</div>"
            );
          }).join("") + "</div>"
        : '<p class="focus-empty">暂无分类数据。</p>';
      const risksHtml = risks.length
        ? '<div class="focus-risk-list">' + risks.map(function (item) {
            const count = Number(item.count) || 0;
            const pct = ((count / riskTotal) * 100).toFixed(1);
            return (
              '<span class="focus-risk-chip"><strong>' + escapeHtml(item.label) + "</strong> " +
              formatNumber(count) + " · " + pct + "%</span>"
            );
          }).join("") + "</div>"
        : "";
      el.innerHTML =
        '<h3 class="focus-subtitle">目录概览</h3>' +
        '<div class="focus-stat-grid">' +
          '<div><span>技能总数</span><strong>' + formatNumber(aas.total) + "</strong></div>" +
          '<div><span>分类数</span><strong>' + formatNumber(aas.categoryCount) + "</strong></div>" +
          '<div><span>当前版本</span><strong>v' + escapeHtml(aas.version || "—") + "</strong></div>" +
          '<div><span>目录日期</span><strong>' + escapeHtml(formatDate(aas.changelogDate)) + "</strong></div>" +
        "</div>" +
        '<h4 class="focus-mini-title">风险标签分布</h4>' + risksHtml +
        '<h4 class="focus-mini-title">热门分类 TOP 10</h4>' + categoriesHtml;
    }
    const cpEl = document.getElementById("aas-checkpoints");
    if (cpEl) {
      const checkpoints = Array.isArray(aas.checkpoints) ? aas.checkpoints : [];
      cpEl.innerHTML =
        '<h3 class="focus-subtitle">目录增长节点</h3>' +
        (checkpoints.length
          ? '<ol class="focus-checkpoint-list">' + checkpoints.map(function (item) {
              return (
                '<li><span class="focus-checkpoint-version">v' + escapeHtml(item.version) + "</span>" +
                '<span class="focus-checkpoint-count">' + formatNumber(item.total) + " skills</span></li>"
              );
            }).join("") +
            '<li class="is-current"><span class="focus-checkpoint-version">v' + escapeHtml(aas.version || "当前") + "</span>" +
            '<span class="focus-checkpoint-count">' + formatNumber(aas.total) + " skills</span></li></ol>"
          : '<p class="focus-empty">暂无增长节点数据。</p>');
    }
  }

  /* ---------------- AAS commits & docs ---------------- */
  function renderCommits() {
    const el = document.getElementById("aas-commits");
    if (!el) return;
    if (!aasCommits.length) {
      el.innerHTML = '<li class="focus-empty">暂无提交数据。</li>';
      return;
    }
    el.innerHTML = aasCommits.map(function (commit) {
      return (
        "<li>" +
          '<span class="focus-commit-date">' + escapeHtml(formatDate(commit.date)) + "</span>" +
          '<span class="focus-commit-main">' +
            link(commit.url, escapeHtml(commit.message), "focus-commit-msg") +
            '<span class="focus-commit-meta">' + escapeHtml(commit.sha) + (commit.author ? " · " + escapeHtml(commit.author) : "") + "</span>" +
          "</span>" +
        "</li>"
      );
    }).join("");
  }

  function renderDocs() {
    const el = document.getElementById("aas-docs");
    if (!el) return;
    if (!aasDocs.length) {
      el.innerHTML = '<li class="focus-empty">暂无文档更新数据。</li>';
      return;
    }
    el.innerHTML = aasDocs.map(function (doc) {
      const label = String(doc.path || "")
        .replace(/^\/docs\//, "")
        .replace(/\/$/, "");
      return (
        "<li>" +
          link(doc.url, escapeHtml(label || doc.path), "focus-doc-link") +
          '<span class="focus-doc-date">' + escapeHtml(formatDate(doc.lastmod)) + "</span>" +
        "</li>"
      );
    }).join("");
  }

  /* ---------------- 蝶动AI导航 ---------------- */
  function renderDiedongKpis() {
    const el = document.getElementById("diedong-kpis");
    if (!el) return;
    if (!diedongKpis.length) {
      el.innerHTML = "";
      return;
    }
    el.innerHTML = diedongKpis.map(function (item) {
      return (
        '<div class="focus-kpi"><span>' + escapeHtml(item.label) + "</span><strong>" +
        escapeHtml(item.value) + "</strong></div>"
      );
    }).join("");
  }

  function projectCard(item) {
    const badges = Array.isArray(item.badges) ? item.badges : [];
    const badgesHtml = badges.length
      ? '<div class="focus-project-badges">' + badges.map(function (badge) {
          return '<span class="tag">' + escapeHtml(badge) + "</span>";
        }).join("") + "</div>"
      : "";
    const metaParts = [];
    if (item.date) metaParts.push(escapeHtml(formatDate(item.date)));
    if (item.language) metaParts.push(escapeHtml(item.language));
    if (item.license) metaParts.push(escapeHtml(item.license));
    const metaHtml = metaParts.length
      ? '<div class="focus-project-meta">' + metaParts.join('<span aria-hidden="true"> · </span>') + "</div>"
      : "";
    return (
      '<article class="focus-project">' +
        '<div class="focus-project-head">' +
          '<a class="focus-project-title" href="' + escapeHtml(safeUrl(item.url)) + '" target="_blank" rel="noopener noreferrer">' +
            escapeHtml(item.title) + "</a>" +
          '<span class="focus-project-stars">★ ' + formatNumber(item.stars) + "</span>" +
        "</div>" +
        (item.tagline ? '<p class="focus-project-tagline">' + escapeHtml(item.tagline) + "</p>" : "") +
        (item.description ? '<p class="focus-project-desc">' + escapeHtml(item.description) + "</p>" : "") +
        badgesHtml +
        metaHtml +
      "</article>"
    );
  }

  function renderDiedong() {
    const kpis = document.getElementById("diedong-kpis");
    renderDiedongKpis(kpis);

    const searchTotal = document.getElementById("diedong-search-total");
    if (searchTotal) {
      searchTotal.textContent = diedong.search && diedong.search.total
        ? "共 " + formatNumber(diedong.search.total) + " 个开源项目"
        : "";
    }

    const searchEl = document.getElementById("diedong-search");
    if (searchEl) {
      searchEl.innerHTML = diedongSearch.length
        ? diedongSearch.map(projectCard).join("")
        : '<p class="focus-empty">暂无搜索知识分类数据。</p>';
    }

    const latestEl = document.getElementById("diedong-latest");
    if (latestEl) {
      latestEl.innerHTML = diedongLatest.length
        ? diedongLatest.map(projectCard).join("")
        : '<p class="focus-empty">暂无全站最新收录数据。</p>';
    }

    const risingEl = document.getElementById("diedong-rising");
    if (risingEl) {
      risingEl.innerHTML = diedongRising.length
        ? diedongRising.map(function (item) {
            return (
              '<li class="focus-rising-item">' +
                '<span class="focus-rising-rank">' + escapeHtml(item.rank) + "</span>" +
                '<span class="focus-rising-main">' +
                  '<a href="' + escapeHtml(safeUrl(item.url)) + '" target="_blank" rel="noopener noreferrer">' +
                    escapeHtml(item.name) + "</a>" +
                  (item.tagline ? '<span class="focus-rising-tag">' + escapeHtml(item.tagline) + "</span>" : "") +
                "</span>" +
                '<span class="focus-rising-num"><b>+' + formatNumber(item.delta) + "</b><small>★ " +
                  formatNumber(item.stars) + "</small></span>" +
              "</li>"
            );
          }).join("")
        : '<li class="focus-empty">暂无星标飙升榜数据。</li>';
    }
  }

  /* ---------------- AgentsLLM ---------------- */
  function renderAgentsllm() {
    const tbody = document.getElementById("agentsllm-list");
    if (!tbody) return;
    if (!agentsllmItems.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="focus-empty">暂无 AgentsLLM 动态。</td></tr>';
      return;
    }
    tbody.innerHTML = agentsllmItems.map(function (item, index) {
      const category = [item.category, item.sectionLabel].filter(Boolean).join(" · ");
      const security = item.security || {};
      return (
        "<tr>" +
          "<td>" + (index + 1) + "</td>" +
          '<td class="focus-skill-name">' + link(item.url, escapeHtml(item.name)) + "</td>" +
          "<td>" + escapeHtml(category || "—") + "</td>" +
          '<td class="focus-skill-desc">' + escapeHtml(item.description || "—") + "</td>" +
          "<td>" + formatNumber(item.stars) + "</td>" +
          '<td><span class="focus-security focus-security-' + escapeHtml(security.level || "pending") + '">' +
            escapeHtml(security.label || "—") + "</span></td>" +
          "<td>" + escapeHtml(item.owner || "—") + "</td>" +
        "</tr>"
      );
    }).join("");
  }

  renderSites();
  renderReleases();
  renderCatalog();
  renderCommits();
  renderDocs();
  renderDiedong();
  renderAgentsllm();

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
