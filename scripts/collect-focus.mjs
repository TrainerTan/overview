#!/usr/bin/env node
/**
 * Collect "focus sites" updates and write focus-data.js.
 *
 * Focus sites:
 *   - Agentic Awesome Skills (AAS): https://aaskills.tech/zh-cn/
 *       catalog aggregate stats, GitHub releases / changelog, recent commits,
 *       recently updated docs from the sitemap.
 *   - AgentsLLM: https://agentsllm.dev/
 *       latest Trending Skills / New This Week cards.
 *
 * Usage:
 *   node scripts/collect-focus.mjs [--out focus-data.js]
 *
 * Each source degrades gracefully: if one source fails, the others are still
 * written and the script exits successfully as long as at least one succeeded.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAgentsLlm } from "./collect-trends.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

function arg(flag, fallback = "") {
  const index = args.indexOf(flag);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
}

const outFile = path.resolve(root, arg("--out", "focus-data.js"));
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const AAS = {
  name: "Agentic Awesome Skills",
  shortName: "AAS",
  url: "https://aaskills.tech/zh-cn/",
  repo: "https://github.com/sickn33/agentic-awesome-skills",
  catalogUrl: "https://aaskills.tech/research/catalog.json",
  changelogUrl: "https://aaskills.tech/changelog/",
  llmsUrl: "https://aaskills.tech/llms.txt"
};
const AGENTSLLM_URL = "https://agentsllm.dev/";
const DIEDONG = {
  name: "蝶动AI导航",
  url: "https://www.diedong.com/",
  searchUrl: "https://www.diedong.com/search-ai/",
  risingUrl: "https://www.diedong.com/rising/",
  llmsUrl: "https://www.diedong.com/llms.txt"
};

async function fetchText(url, { accept = "*/*", timeout = 25000, retries = 1, headers = {} } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "user-agent": UA, accept, ...headers },
        redirect: "follow",
        signal: AbortSignal.timeout(timeout)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  throw lastError;
}

async function fetchJson(url, options) {
  return JSON.parse(await fetchText(url, { accept: "application/json", ...options }));
}

function truncate(text, max) {
  const value = String(text ?? "").trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function clean(text) {
  return String(text ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanInline(text) {
  return String(text ?? "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function parseRelease(release) {
  const tag = String(release.tag_name || "").replace(/^v/i, "");
  const rawName = String(release.name || "").trim();
  const titleMatch = rawName.match(/"([^"]+)"/);
  const body = String(release.body || "");
  const lines = body.split(/\r?\n/);

  let summary = "";
  const summaryLines = [];
  let inSummary = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^#{2,3}\s/.test(trimmed)) {
      if (inSummary && summaryLines.length) break;
      if (!inSummary && /^##\s/.test(trimmed)) {
        inSummary = true;
        continue;
      }
      continue;
    }
    if (inSummary && trimmed && !/^#{2,3}\s/.test(trimmed)) summaryLines.push(trimmed);
  }
  summary = truncate(cleanInline(summaryLines.join(" ")), 240);

  const newSkills = [];
  let inNewSkills = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^###\s+new skills/i.test(trimmed)) {
      inNewSkills = true;
      continue;
    }
    if (/^###\s+/.test(trimmed)) {
      inNewSkills = false;
      continue;
    }
    if (!inNewSkills) continue;
    for (const match of line.matchAll(/`([a-z0-9][a-z0-9-]{2,})`/gi)) {
      const name = match[1];
      if (!newSkills.includes(name)) newSkills.push(name);
      if (newSkills.length >= 12) break;
    }
    if (newSkills.length >= 12) break;
  }

  return {
    version: tag || rawName,
    name: rawName,
    title: titleMatch ? titleMatch[1] : rawName.replace(/^v?[\d.]+\s*/i, "").replace(/^"|"$/g, ""),
    publishedAt: release.published_at || "",
    url: release.html_url || "",
    prerelease: Boolean(release.prerelease),
    summary,
    newSkills
  };
}

function parseCommit(commit) {
  const message = String((commit.commit && commit.commit.message) || "");
  return {
    sha: String(commit.sha || "").slice(0, 7),
    fullSha: String(commit.sha || ""),
    message: truncate(message.split(/\r?\n/)[0], 140),
    date: (commit.commit && commit.commit.author && commit.commit.author.date) || "",
    author: (commit.commit && commit.commit.author && commit.commit.author.name) || "",
    url: commit.html_url || ""
  };
}

function parseSitemapDocs(xml) {
  const docs = [];
  for (const match of String(xml ?? "").matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = match[1];
    const loc = (block.match(/<loc>([^<]+)<\/loc>/) || [])[1] || "";
    const lastmod = (block.match(/<lastmod>([^<]+)<\/lastmod>/) || [])[1] || "";
    if (!loc || !lastmod) continue;
    let pathname = "";
    try {
      pathname = new URL(loc).pathname;
    } catch {
      continue;
    }
    if (!/^\/docs\/[^/]+\/$/.test(pathname)) continue;
    docs.push({ url: loc, path: pathname, lastmod: lastmod.slice(0, 10) });
  }
  return docs
    .sort((a, b) => b.lastmod.localeCompare(a.lastmod) || a.path.localeCompare(b.path))
    .slice(0, 8);
}

async function collectAaskills() {
  const ghHeaders = {};
  if (process.env.GITHUB_TOKEN) ghHeaders.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const [catalogResult, releasesResult, commitsResult, sitemapResult] = await Promise.allSettled([
    fetchJson(AAS.catalogUrl),
    fetchJson(`${AAS.repo.replace("github.com", "api.github.com/repos")}/releases?per_page=8`, { headers: ghHeaders }),
    fetchJson(`${AAS.repo.replace("github.com", "api.github.com/repos")}/commits?per_page=12`, { headers: ghHeaders }),
    fetchText("https://aaskills.tech/sitemap.xml", { accept: "application/xml" })
  ]);

  const catalog = catalogResult.status === "fulfilled" ? catalogResult.value : null;
  const releases = releasesResult.status === "fulfilled" && Array.isArray(releasesResult.value)
    ? releasesResult.value.map(parseRelease)
    : [];
  const commits = commitsResult.status === "fulfilled" && Array.isArray(commitsResult.value)
    ? commitsResult.value.map(parseCommit)
    : [];
  const docsUpdated = sitemapResult.status === "fulfilled" ? parseSitemapDocs(sitemapResult.value) : [];

  const categories = Array.isArray(catalog && catalog.categories)
    ? [...catalog.categories].sort((a, b) => (b.count || 0) - (a.count || 0))
    : [];
  const risks = Array.isArray(catalog && catalog.risks) ? catalog.risks : [];
  const pluginSupport = Array.isArray(catalog && catalog.pluginSupport) ? catalog.pluginSupport : [];
  const checkpoints = Array.isArray(catalog && catalog.checkpoints) ? catalog.checkpoints : [];

  const ok = Boolean(catalog || releases.length || commits.length);
  const latestRelease = releases[0] || null;

  return {
    ok,
    name: AAS.name,
    shortName: AAS.shortName,
    url: AAS.url,
    repo: AAS.repo,
    changelogUrl: AAS.changelogUrl,
    version: catalog ? String(catalog.version || "") : "",
    changelogDate: catalog ? String(catalog.changelogDate || "") : "",
    total: catalog ? Number(catalog.total) || 0 : 0,
    categoryCount: categories.length,
    categories: categories.slice(0, 10),
    risks,
    pluginSupport,
    checkpoints,
    latestRelease,
    releases,
    commits,
    docsUpdated,
    errors: {
      catalog: catalogResult.status === "rejected" ? catalogResult.reason.message : "",
      releases: releasesResult.status === "rejected" ? releasesResult.reason.message : "",
      commits: commitsResult.status === "rejected" ? commitsResult.reason.message : "",
      sitemap: sitemapResult.status === "rejected" ? sitemapResult.reason.message : ""
    }
  };
}

/* ---------- 蝶动AI导航 (diedong.com) ---------- */

function parseDiedongKpis(html) {
  const kpis = [];
  for (const match of String(html ?? "").matchAll(/<div class="kpi-card">([\s\S]*?)<\/div>/g)) {
    const block = match[1];
    const label = clean((block.match(/class="kpi-label">([\s\S]*?)<\/span>/) || [])[1] || "");
    const value = clean((block.match(/class="kpi-value">([\s\S]*?)<\/span>/) || [])[1] || "");
    if (label && value) kpis.push({ label, value });
  }
  return kpis;
}

function parseProjectCards(html, limit = 12) {
  const cards = String(html ?? "").split('<article class="proj-card').slice(1);
  const items = [];
  for (const block of cards) {
    const href = (block.match(/<a class="proj-top" href="([^"]+)"/) || [])[1] || "";
    const title = clean((block.match(/class="proj-title">([\s\S]*?)<\/span>/) || [])[1] || "");
    if (!href || !title) continue;
    const badges = [...block.matchAll(/<i class="badge[^"]*">([\s\S]*?)<\/i>/g)]
      .map((m) => clean(m[1]))
      .filter(Boolean);
    const tagline = clean((block.match(/class="proj-tagline">([\s\S]*?)<\/p>/) || [])[1] || "");
    const description = clean((block.match(/class="proj-desc">([\s\S]*?)<\/p>/) || [])[1] || "");
    const stars = Number.parseInt(
      String((block.match(/class="meta-star">★\s*([\d,]+)/) || [])[1] || "0").replace(/,/g, ""),
      10
    ) || 0;
    const date = clean((block.match(/class="meta-date">([^<]+)/) || [])[1] || "");
    const language = clean((block.match(/class="meta-lang">([^<]+)/) || [])[1] || "");
    const license = clean((block.match(/class="meta-lic">([^<]+)/) || [])[1] || "");
    items.push({
      title,
      url: /^https?:\/\//i.test(href) ? href : `https://www.diedong.com${href}`,
      tagline: truncate(tagline, 120),
      description: truncate(description, 160),
      badges: badges.slice(0, 4),
      stars,
      date,
      language,
      license
    });
    if (items.length >= limit) break;
  }
  return items;
}

function extractLatestSection(html) {
  const marker = String(html ?? "").indexOf("最新收录");
  if (marker < 0) return "";
  const start = html.indexOf('<div class="card-grid">', marker);
  if (start < 0) return "";
  const end = html.indexOf("</section>", start);
  return end > start ? html.slice(start, end) : html.slice(start);
}

function parseRising(html, limit = 15) {
  const blocks = String(html ?? "").split('<a class="rs-item"').slice(1);
  const items = [];
  for (const block of blocks) {
    const href = (block.match(/href="([^"]+)"/) || [])[1] || "";
    const name = clean((block.match(/class="rs-name">([\s\S]*?)<\/span>/) || [])[1] || "");
    if (!href || !name) continue;
    const rank = Number.parseInt((block.match(/class="rs-no">(\d+)</) || [])[1] || "0", 10) || items.length + 1;
    const tagline = clean((block.match(/class="rs-tag">([\s\S]*?)<\/span>/) || [])[1] || "");
    const delta = Number.parseInt(
      String((block.match(/class="rs-delta">\+?([\d,]+)/) || [])[1] || "0").replace(/,/g, ""),
      10
    ) || 0;
    const stars = Number.parseInt(
      String((block.match(/class="rs-star">★\s*([\d,]+)/) || [])[1] || "0").replace(/,/g, ""),
      10
    ) || 0;
    items.push({
      rank,
      name,
      url: /^https?:\/\//i.test(href) ? href : `https://www.diedong.com${href}`,
      tagline: truncate(tagline, 120),
      delta,
      stars
    });
    if (items.length >= limit) break;
  }
  return items;
}

async function collectDiedong() {
  const [homeResult, searchResult, risingResult, llmsResult] = await Promise.allSettled([
    fetchText(DIEDONG.url, { accept: "text/html,application/xhtml+xml" }),
    fetchText(DIEDONG.searchUrl, { accept: "text/html,application/xhtml+xml" }),
    fetchText(DIEDONG.risingUrl, { accept: "text/html,application/xhtml+xml" }),
    fetchText(DIEDONG.llmsUrl, { accept: "text/plain" })
  ]);

  const homeHtml = homeResult.status === "fulfilled" ? homeResult.value : "";
  const searchHtml = searchResult.status === "fulfilled" ? searchResult.value : "";
  const risingHtml = risingResult.status === "fulfilled" ? risingResult.value : "";
  const llmsText = llmsResult.status === "fulfilled" ? llmsResult.value : "";

  const kpis = parseDiedongKpis(homeHtml);
  const latest = parseProjectCards(extractLatestSection(homeHtml), 12);
  const searchItems = parseProjectCards(searchHtml, 12);
  const searchTotalMatch = clean(searchHtml).match(/共收录\s*([\d,]+)\s*个开源项目/);
  const searchTotal = searchTotalMatch ? Number.parseInt(searchTotalMatch[1].replace(/,/g, ""), 10) : 0;
  const rising = parseRising(risingHtml, 15);
  const llmsMatch = clean(llmsText).match(/收录\s*([\d,]+)\s*个开源与商用 AI 项目，覆盖\s*(\d+)\s*个分类/);
  const totalProjects = llmsMatch ? Number.parseInt(llmsMatch[1].replace(/,/g, ""), 10) : 0;
  const categoryCount = llmsMatch ? Number.parseInt(llmsMatch[2], 10) : 0;

  const ok = Boolean(latest.length || searchItems.length || rising.length);
  return {
    ok,
    name: DIEDONG.name,
    url: DIEDONG.url,
    searchUrl: DIEDONG.searchUrl,
    risingUrl: DIEDONG.risingUrl,
    totalProjects,
    categoryCount,
    kpis,
    latest,
    search: { total: searchTotal, items: searchItems },
    rising,
    errors: {
      home: homeResult.status === "rejected" ? homeResult.reason.message : "",
      search: searchResult.status === "rejected" ? searchResult.reason.message : "",
      rising: risingResult.status === "rejected" ? risingResult.reason.message : "",
      llms: llmsResult.status === "rejected" ? llmsResult.reason.message : ""
    }
  };
}

async function collectAgentsllm() {
  try {
    const html = await fetchText(AGENTSLLM_URL, { accept: "text/html,application/xhtml+xml" });
    const items = parseAgentsLlm(html);
    return { ok: items.length > 0, url: AGENTSLLM_URL, items };
  } catch (error) {
    return { ok: false, url: AGENTSLLM_URL, items: [], error: error.message };
  }
}

async function main() {
  const generatedAt = new Date().toISOString();
  const [aaskills, agentsllm, diedong] = await Promise.all([
    collectAaskills(),
    collectAgentsllm(),
    collectDiedong()
  ]);

  const payload = {
    generatedAt,
    status: { aaskills: aaskills.ok, agentsllm: agentsllm.ok, diedong: diedong.ok },
    agentsllm,
    aaskills,
    diedong
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(
    outFile,
    `/* Auto-generated by scripts/collect-focus.mjs. Do not edit by hand. */\nwindow.FOCUS_DATA = ${JSON.stringify(payload, null, 2)};\n`,
    "utf8"
  );
  console.log(
    `focus data: AgentsLLM ${agentsllm.items.length} items (${agentsllm.ok ? "ok" : "failed"}); AAS v${aaskills.version || "?"} total ${aaskills.total}, ${aaskills.releases.length} releases, ${aaskills.commits.length} commits (${aaskills.ok ? "ok" : "failed"}); 蝶动 total ${diedong.totalProjects}, search-ai ${diedong.search.total} (${diedong.search.items.length} items), rising ${diedong.rising.length} (${diedong.ok ? "ok" : "failed"})`
  );
  console.log(`written: ${path.relative(root, outFile)}`);

  if (!agentsllm.ok && !aaskills.ok && !diedong.ok) {
    console.error("All focus sources failed.");
    process.exit(1);
  }
}

if (path.resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`collect-focus crashed: ${error.message}`);
    process.exit(1);
  });
}
