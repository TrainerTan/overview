#!/usr/bin/env node
/**
 * Validate the overview static site.
 *
 * Usage:
 *   node scripts/check-site.mjs [--report <path>]
 *
 * Checks:
 *   - required files exist
 *   - sites.js / app.js compile and sites.js matches the expected schema
 *   - HTML has a title, unique ids, working in-page anchors and local assets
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
  "styles.css",
  "app.js",
  "sites.js",
  "llms.txt",
  "README.md",
  "assets/favicon.svg"
];
for (const file of requiredFiles) {
  check(`file exists: ${file}`, exists(file));
}

/* ---------- 2. scripts & config schema ---------- */
let config = null;
try {
  for (const script of ["sites.js", "app.js"]) {
    new vm.Script(read(script), { filename: script });
    check(`syntax: ${script}`, true);
  }
  const sandbox = { window: {} };
  vm.runInNewContext(read("sites.js"), sandbox, { filename: "sites.js", timeout: 2000 });
  config = sandbox.window.SITE_HUB;
  check("config: window.SITE_HUB is defined", Boolean(config && typeof config === "object"));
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
