#!/usr/bin/env node
/**
 * Validate the overview static site.
 *
 * Usage:
 *   node scripts/check-site.mjs [--report <path>]
 *
 * Checks:
 *   - required files exist
 *   - sites.js / app.js / trends.js / skills.js / focus.js compile and sites.js matches the expected schema
 *   - HTML has a title, unique ids, working in-page anchors and local assets
 *   - digests/trends-data.js is valid, uses a <= 31 day window and has no expired digest pages
 *   - focus-data.js is valid (AAS + AgentsLLM + 蝶动AI导航 schema)
 *   - styles.css braces are balanced
 *   - llms.txt exists and mentions the site title
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const reportArgIndex = args.indexOf("--report");
const reportPath =
  reportArgIndex !== -1 ? path.resolve(root, args[reportArgIndex + 1] || "site-report.json") : null;

const results = [];
let failed = 0;

function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function exists(rel) {
  return fs.existsSync(path.join(root, rel));
}

/* ---------- 1. Required files ---------- */
const requiredFiles = [
  "index.html",
  "trends.html",
  "skills.html",
  "focus.html",
  "styles.css",
  "app.js",
  "trends.js",
  "skills-data.js",
  "skills.js",
  "focus.js",
  "focus-data.js",
  "sites.js",
  "llms.txt",
  "README.md",
  "digests/README.md",
  "digests/trends-data.js",
  "assets/favicon.svg"
];
for (const file of requiredFiles) {
  check(`file exists: ${file}`, exists(file));
}

/* ---------- 2. scripts & config schema ---------- */
let config = null;
try {
  for (const script of ["sites.js", "app.js", "trends.js", "skills-data.js", "skills.js", "focus.js", "focus-data.js"]) {
    new vm.Script(read(script), { filename: script });
    check(`syntax: ${script}`, true);
  }
  const sandbox = { window: {} };
  vm.runInNewContext(read("sites.js"), sandbox, { filename: "sites.js", timeout: 2000 });
  config = sandbox.window.SITE_HUB;
  check("config: window.SITE_HUB is defined", Boolean(config && typeof config === "object"));

  const skillSandbox = { window: {} };
  vm.runInNewContext(read("skills-data.js"), skillSandbox, { filename: "skills-data.js", timeout: 2000 });
  const skillHub = skillSandbox.window.SKILLS_HUB;
  const skillCategories = skillHub && Array.isArray(skillHub.categories) ? skillHub.categories : [];
  const skillItems = skillHub && Array.isArray(skillHub.skills) ? skillHub.skills : [];
  const skillCatIds = new Set(skillCategories.map((c) => c.id));
  const skillProblems = [];
  skillItems.forEach((skill, index) => {
    const label = skill.name || `#${index}`;
    if (!skill.name) skillProblems.push(`${label}: missing name`);
    if (!skill.title) skillProblems.push(`${label}: missing title`);
    if (!skill.summary) skillProblems.push(`${label}: missing summary`);
    if (!skillCatIds.has(skill.category)) skillProblems.push(`${label}: unknown category "${skill.category}"`);
    if (!/^https?:\/\//i.test(skill.url || "")) skillProblems.push(`${label}: url must start with http(s)://`);
  });
  check(
    "skills: window.SKILLS_HUB schema is valid",
    Boolean(skillHub && typeof skillHub === "object") &&
      skillCategories.every((c) => c && c.id && c.label && c.description) &&
      skillProblems.length === 0,
    `${skillItems.length} skills, ${skillCategories.length} categories${skillProblems.length ? `; ${skillProblems.join("; ")}` : ""}`
  );
} catch (error) {
  check("sites.js loads without errors", false, error.message);
}

if (config && typeof config === "object") {
  const profile = config.profile || {};
  const categories = Array.isArray(config.categories) ? config.categories : [];
  const sites = Array.isArray(config.sites) ? config.sites : [];
  const categoryIds = new Set(categories.map((c) => c.id));

  check("profile: name and siteTitle are set", Boolean(profile.name && profile.siteTitle));
  check(
    "categories: includes 'all'",
    categories.some((c) => c.id === "all"),
    `${categories.length} categories`
  );
  check("sites: at least one entry", sites.length > 0, `${sites.length} sites`);

  const titles = new Set();
  const urls = new Set();
  const problems = [];

  sites.forEach((site, index) => {
    const label = site.title || `#${index}`;
    if (!site.title) problems.push(`${label}: missing title`);
    if (!site.description) problems.push(`${label}: missing description`);
    if (!categoryIds.has(site.category) || site.category === "all") {
      problems.push(`${label}: unknown category "${site.category}"`);
    }
    if (site.status && !["online", "soon"].includes(site.status)) {
      problems.push(`${label}: invalid status "${site.status}"`);
    }
    const isSoon = site.status === "soon";
    if (!isSoon && !/^https?:\/\//i.test(site.url || "")) {
      problems.push(`${label}: url must start with http(s)://`);
    }
    if (isSoon && site.url) {
      problems.push(`${label}: soon site should not set url`);
    }
    if (site.tags !== undefined && !Array.isArray(site.tags)) {
      problems.push(`${label}: tags must be an array`);
    }
    if (site.title && titles.has(site.title)) problems.push(`${label}: duplicate title`);
    if (site.title) titles.add(site.title);
    if (!isSoon && site.url && urls.has(site.url)) problems.push(`${label}: duplicate url`);
    if (!isSoon && site.url) urls.add(site.url);
  });

  check("sites: entries follow the schema", problems.length === 0, problems.join("; "));

  /* ---------- 3. HTML checks ---------- */
  if (exists("index.html")) {
    const html = read("index.html");
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
    check("html: <title> is present", Boolean(title.trim()), JSON.stringify(title));
    if (profile.siteTitle) {
      check("html: <title> matches profile.siteTitle", title === profile.siteTitle);
    }

    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
    check("html: ids are unique", duplicates.length === 0, [...new Set(duplicates)].join(", "));

    const anchors = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    const missingAnchors = [...new Set(anchors.filter((a) => a && !ids.includes(a)))];
    check("html: in-page anchors resolve", missingAnchors.length === 0, missingAnchors.join(", "));

    const localAssets = [
      ...new Set(
        [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
          .map((m) => m[1])
          .filter((url) => !/^(?:https?:)?\/\//i.test(url))
          .filter((url) => !/^(?:#|mailto:|tel:|data:|javascript:)/i.test(url))
          .map((url) => url.split(/[?#]/)[0])
          .filter(Boolean)
      )
    ];
    const missingAssets = localAssets.filter((asset) => !exists(asset));
    check(
      "html: local assets exist",
      missingAssets.length === 0,
      missingAssets.length ? missingAssets.join(", ") : `${localAssets.length} references`
    );

    const hasHotspotEntry = /href="trends\.html"/.test(html);
    const hasDigestEntry = /digests\//.test(html);
    check(
      "html: index links to hotspot page and digest library",
      hasHotspotEntry && hasDigestEntry,
      `${hasHotspotEntry ? "trends.html" : "missing trends.html"}, ${hasDigestEntry ? "digests/" : "missing digests/"}`
    );
  }

  if (exists("trends.html")) {
    const html = read("trends.html");
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
    check("trends html: <title> is present", Boolean(title.trim()), JSON.stringify(title));
    check("trends html: <title> mentions 热点追踪", title.includes("热点追踪"));

    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
    check("trends html: ids are unique", duplicates.length === 0, [...new Set(duplicates)].join(", "));

    const anchors = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    const missingAnchors = [...new Set(anchors.filter((a) => a && !ids.includes(a)))];
    check("trends html: in-page anchors resolve", missingAnchors.length === 0, missingAnchors.join(", "));

    const localAssets = [
      ...new Set(
        [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
          .map((m) => m[1])
          .filter((url) => !/^(?:https?:)?\/\//i.test(url))
          .filter((url) => !/^(?:#|mailto:|tel:|data:|javascript:)/i.test(url))
          .map((url) => url.split(/[?#]/)[0])
          .filter(Boolean)
      )
    ];
    const missingAssets = localAssets.filter((asset) => !exists(asset));
    check(
      "trends html: local assets exist",
      missingAssets.length === 0,
      missingAssets.length ? missingAssets.join(", ") : `${localAssets.length} references`
    );
    check(
      "trends html: loads hotspot data and links to digest library",
      html.includes("digests/trends-data.js") && html.includes("digests/README.md")
    );
  }

  if (exists("skills.html")) {
    const html = read("skills.html");
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
    check("skills html: <title> is present", Boolean(title.trim()), JSON.stringify(title));
    check("skills html: <title> mentions 技能仓库", title.includes("技能仓库"));

    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
    check("skills html: ids are unique", duplicates.length === 0, [...new Set(duplicates)].join(", "));

    const anchors = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    const missingAnchors = [...new Set(anchors.filter((a) => a && !ids.includes(a)))];
    check("skills html: in-page anchors resolve", missingAnchors.length === 0, missingAnchors.join(", "));

    const localAssets = [
      ...new Set(
        [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
          .map((m) => m[1])
          .filter((url) => !/^(?:https?:)?\/\//i.test(url))
          .filter((url) => !/^(?:#|mailto:|tel:|data:|javascript:)/i.test(url))
          .map((url) => url.split(/[?#]/)[0])
          .filter(Boolean)
      )
    ];
    const missingAssets = localAssets.filter((asset) => !exists(asset));
    check(
      "skills html: local assets exist",
      missingAssets.length === 0,
      missingAssets.length ? missingAssets.join(", ") : `${localAssets.length} references`
    );
    check(
      "skills html: loads skills scripts and repo link",
      html.includes("skills-data.js") && html.includes("skills.js") && html.includes("github.com/TrainerTan/jasper-skills")
    );
  }

  if (exists("focus.html")) {
    const html = read("focus.html");
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
    check("focus html: <title> is present", Boolean(title.trim()), JSON.stringify(title));
    check("focus html: <title> mentions 重点关注", title.includes("重点关注"));

    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
    check("focus html: ids are unique", duplicates.length === 0, [...new Set(duplicates)].join(", "));

    const anchors = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    const missingAnchors = [...new Set(anchors.filter((a) => a && !ids.includes(a)))];
    check("focus html: in-page anchors resolve", missingAnchors.length === 0, missingAnchors.join(", "));

    const localAssets = [
      ...new Set(
        [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
          .map((m) => m[1])
          .filter((url) => !/^(?:https?:)?\/\//i.test(url))
          .filter((url) => !/^(?:#|mailto:|tel:|data:|javascript:)/i.test(url))
          .map((url) => url.split(/[?#]/)[0])
          .filter(Boolean)
      )
    ];
    const missingAssets = localAssets.filter((asset) => !exists(asset));
    check(
      "focus html: local assets exist",
      missingAssets.length === 0,
      missingAssets.length ? missingAssets.join(", ") : `${localAssets.length} references`
    );
    check(
      "focus html: loads focus scripts and data",
      html.includes("focus-data.js") && html.includes("focus.js") && html.includes("sites.js")
    );
    check(
      "focus html: nav links to focus page as current",
      /href="focus\.html"/.test(html) && /aria-current="page"/.test(html)
    );
  }

  /* ---------- 3b. Hotspot data & retention ---------- */
  if (exists("digests/trends-data.js")) {
    try {
      const sandbox = { window: {} };
      vm.runInNewContext(read("digests/trends-data.js"), sandbox, {
        filename: "digests/trends-data.js",
        timeout: 2000
      });
      const trends = sandbox.window.TRENDS_DATA;
      const isObject = Boolean(trends && typeof trends === "object");
      check("trends data: window.TRENDS_DATA is defined", isObject);

      if (isObject) {
        const retentionDays = Number(trends.retentionDays);
        const days = Array.isArray(trends.days) ? trends.days : [];
        const items = Array.isArray(trends.items) ? trends.items : [];
        const categories = Array.isArray(trends.categories) ? trends.categories : [];
        const tags = Array.isArray(trends.tags) ? trends.tags : [];
        const windowStart = (trends.window && trends.window.start) || "";
        const windowEnd = (trends.window && trends.window.end) || "";

        check(
          "trends data: retention window is at most one month",
          retentionDays >= 1 && retentionDays <= 31,
          `${retentionDays} days`
        );
        check(
          "trends data: window dates are set",
          /^\d{4}-\d{2}-\d{2}$/.test(windowStart) && /^\d{4}-\d{2}-\d{2}$/.test(windowEnd) && windowStart <= windowEnd,
          `${windowStart} ~ ${windowEnd}`
        );
        check(
          "trends data: days fit inside retention window",
          days.length <= retentionDays &&
            days.every((day) => day.date >= windowStart && day.date <= windowEnd) &&
            days.every((day) => /^digests\/\d{4}-\d{2}-\d{2}\.md$/.test(day.digest || "")),
          `${days.length} days`
        );

        const badItems = items.filter(
          (item) =>
            !item ||
            typeof item.id !== "string" ||
            typeof item.title !== "string" ||
            !item.title.trim() ||
            !/^https?:\/\//i.test(item.url || "") ||
            !/^\d{4}-\d{2}-\d{2}$/.test(item.date || "") ||
            item.date < windowStart ||
            item.date > windowEnd ||
            typeof item.category !== "string" ||
            !Array.isArray(item.tags)
        );
        const itemTotal = days.reduce((sum, day) => sum + (Number(day.itemCount) || 0), 0);
        check(
          "trends data: items are tagged and inside the window",
          badItems.length === 0 && items.length === itemTotal,
          `${items.length} items, ${badItems.length} invalid`
        );
        check(
          "trends data: categories and tags are defined",
          categories.length > 0 &&
            tags.length > 0 &&
            categories.every((c) => c && c.id && c.label) &&
            tags.every((t) => t && t.id && t.label),
          `${categories.length} categories, ${tags.length} tags`
        );

        const digestDir = path.join(root, "digests");
        const expired = fs
          .readdirSync(digestDir)
          .filter((name) => /^\d{4}-\d{2}-\d{2}\.md$/.test(name) && name.slice(0, 10) < windowStart)
          .sort();
        check(
          "trends data: expired digest pages are removed",
          expired.length === 0,
          expired.length ? expired.join(", ") : `>= ${windowStart}`
        );
      }
    } catch (error) {
      check("trends data: loads without errors", false, error.message);
    }
  }

  /* ---------- 3c. Focus data ---------- */
  if (exists("focus-data.js")) {
    try {
      const sandbox = { window: {} };
      vm.runInNewContext(read("focus-data.js"), sandbox, {
        filename: "focus-data.js",
        timeout: 2000
      });
      const focus = sandbox.window.FOCUS_DATA;
      const isObject = Boolean(focus && typeof focus === "object");
      check("focus data: window.FOCUS_DATA is defined", isObject);

      if (isObject) {
        const aas = focus.aaskills || {};
        const agentsllm = focus.agentsllm || {};
        const diedong = focus.diedong || {};
        const aasReleases = Array.isArray(aas.releases) ? aas.releases : [];
        const aasCommits = Array.isArray(aas.commits) ? aas.commits : [];
        const agentsllmItems = Array.isArray(agentsllm.items) ? agentsllm.items : [];
        const diedongRising = Array.isArray(diedong.rising) ? diedong.rising : [];

        const aasProblems = [];
        if (!/^https?:\/\//i.test(aas.url || "")) aasProblems.push("aaskills.url must be http(s)");
        if (!aas.version) aasProblems.push("aaskills.version missing");
        if (typeof aas.total !== "number" || aas.total < 0) aasProblems.push("aaskills.total must be a non-negative number");
        aasReleases.forEach((r, i) => {
          if (!r || !/^v?\d/.test(r.version || "")) aasProblems.push(`release #${i}: missing version`);
        });
        aasCommits.forEach((c, i) => {
          if (!c || !c.message || !c.date) aasProblems.push(`commit #${i}: missing message or date`);
        });
        check(
          "focus data: aaskills schema is valid",
          aasProblems.length === 0,
          aasProblems.length ? aasProblems.join("; ") : `v${aas.version}, ${aas.total} skills, ${aasReleases.length} releases`
        );

        const agentProblems = [];
        if (!/^https?:\/\//i.test(agentsllm.url || "")) agentProblems.push("agentsllm.url must be http(s)");
        agentsllmItems.forEach((item, i) => {
          const label = item.name || `#${i}`;
          if (!item.name) agentProblems.push(`${label}: missing name`);
          if (!/^https?:\/\//i.test(item.url || "")) agentProblems.push(`${label}: url must start with http(s)://`);
        });
        check(
          "focus data: agentsllm schema is valid",
          agentProblems.length === 0,
          agentProblems.length ? agentProblems.join("; ") : `${agentsllmItems.length} items`
        );

        const diedongProblems = [];
        if (!/^https?:\/\//i.test(diedong.url || "")) diedongProblems.push("diedong.url must be http(s)");
        diedongRising.forEach((item, i) => {
          const label = item.name || `#${i}`;
          if (!item.name) diedongProblems.push(`${label}: missing name`);
          if (!/^https?:\/\//i.test(item.url || "")) diedongProblems.push(`${label}: url must start with http(s)://`);
        });
        check(
          "focus data: diedong schema is valid",
          diedongProblems.length === 0,
          diedongProblems.length ? diedongProblems.join("; ") : `${diedong.totalProjects || 0} projects, ${diedongRising.length} rising`
        );
      }
    } catch (error) {
      check("focus data: loads without errors", false, error.message);
    }
  }

  /* ---------- 4. CSS braces ---------- */
  if (exists("styles.css")) {
    const css = read("styles.css");
    const open = (css.match(/\{/g) || []).length;
    const close = (css.match(/\}/g) || []).length;
    check("css: braces balanced", open === close, `${open} / ${close}`);
  }

  /* ---------- 5. llms.txt ---------- */
  if (exists("llms.txt")) {
    const llms = read("llms.txt").trim();
    check("llms.txt: starts with a markdown H1", llms.startsWith("# "));
    if (profile.siteTitle) {
      check("llms.txt: mentions the site title", llms.includes(profile.siteTitle));
    }
  }
}

/* ---------- Report ---------- */
const passed = results.length - failed;
const summary = { generatedAt: new Date().toISOString(), ok: failed === 0, total: results.length, passed, failed, results };
console.log(`\n${summary.ok ? "OK" : "FAILED"}: ${passed}/${results.length} checks passed`);

if (reportPath) {
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const esc = (value) => String(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
  const rows = results.map((r) => `| ${r.ok ? "✅" : "❌"} | ${esc(r.name)} | ${esc(r.detail)} |`);
  const md = [
    "## 站点校验结果",
    "",
    `**结果**：${summary.ok ? "✅ 全部通过" : `❌ ${failed} 项失败`}（${passed}/${results.length}）`,
    "",
    "| 状态 | 检查项 | 说明 |",
    "| --- | --- | --- |",
    ...rows,
    ""
  ].join("\n");
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md, "utf8");
}

process.exit(failed === 0 ? 0 : 1);
