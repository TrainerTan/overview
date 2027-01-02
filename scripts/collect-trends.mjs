#!/usr/bin/env node
/**
 * Collect and organize daily trending info from AgentsLLM (focus source),
 * Product Hunt, GitHub Trending, Hacker News, Hugging Face and TechCrunch AI,
 * then write a Markdown digest, the digest index and hotspot data (deleting
 * digests outside the rolling window).
 *
 * Usage:
 *   node scripts/collect-trends.mjs [--out-dir digests] [--date YYYY-MM-DD]
 *                                   [--agentsllm-limit 12]
 *                                   [--ph-limit 10] [--gh-limit 25] [--gh-board-limit 15]
 *                                   [--hn-limit 8] [--hf-limit 8] [--paper-limit 6]
 *                                   [--news-limit 8] [--raw-out <path>]
 *
 * Sources: AgentsLLM (https://agentsllm.dev/ trending + new skills, highlighted),
 * Product Hunt, GitHub Trending (collect up to 25 daily candidates, then publish
 * new-arrival, fastest-growing and hottest boards of up to 15 each), Hacker News,
 * Hugging Face trending models, Hugging Face daily papers and TechCrunch AI news.
 * --raw-out writes the collected raw items as JSON, which can be passed to
 * scripts/curate-with-copilot.mjs for AI curation.
 *
 * No third-party dependencies. Each source degrades gracefully: if one source
 * fails, the digest is still generated with a warning for that section.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildTrendsIndex, parseDigestItems } from "./build-trends-index.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

function arg(flag, fallback = "") {
  const index = args.indexOf(flag);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const outDir = path.resolve(root, arg("--out-dir", "digests"));
const dateArg = arg("--date", "");
const rawOut = arg("--raw-out", "");
const today = /^\d{4}-\d{2}-\d{2}$/.test(dateArg) ? dateArg : new Date().toISOString().slice(0, 10);
const limits = {
  agentsllm: clampInt(arg("--agentsllm-limit", "12"), 1, 30, 12),
  ph: clampInt(arg("--ph-limit", "10"), 1, 20, 10),
  gh: clampInt(arg("--gh-limit", "25"), 1, 100, 25),
  ghBoard: clampInt(arg("--gh-board-limit", "15"), 1, 100, 15),
  hn: clampInt(arg("--hn-limit", "8"), 1, 20, 8),
  hf: clampInt(arg("--hf-limit", "8"), 1, 20, 8),
  papers: clampInt(arg("--paper-limit", "6"), 1, 20, 6),
  news: clampInt(arg("--news-limit", "8"), 1, 20, 8)
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const SOURCES = [
  {
    key: "agentsllm",
    label: "AgentsLLM",
    url: "https://agentsllm.dev/",
    accept: "text/html,application/xhtml+xml"
  },
  {
    key: "ph",
    label: "Product Hunt",
    url: "https://www.producthunt.com/feed",
    accept: "application/atom+xml, application/xml;q=0.9, */*;q=0.8"
  },
  {
    key: "gh",
    label: "GitHub Trending",
    url: "https://github.com/trending?since=daily",
    accept: "text/html,application/xhtml+xml"
  },
  {
    key: "hn",
    label: "Hacker News",
    url: "https://hacker-news.firebaseio.com/v0/topstories.json",
    accept: "application/json"
  },
  {
    key: "hf",
    label: "Hugging Face Models",
    url: `https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=${limits.hf}`,
    accept: "application/json"
  },
  {
    key: "papers",
    label: "Hugging Face Papers",
    url: `https://huggingface.co/api/daily_papers?limit=${limits.papers}`,
    accept: "application/json"
  },
  {
    key: "news",
    label: "TechCrunch AI",
    url: "https://techcrunch.com/category/artificial-intelligence/feed/",
    accept: "application/rss+xml, application/xml;q=0.9, */*;q=0.8"
  }
];

/* ---------- fetch + text helpers ---------- */

async function fetchText(url, { accept = "*/*", timeout = 20000, retries = 1 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "user-agent": UA, accept },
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

function decodeEntities(text) {
  return String(text ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function stripCdata(text) {
  return String(text ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

function stripTags(html) {
  return String(html ?? "").replace(/<[^>]*>/g, " ");
}

function clean(text) {
  return decodeEntities(stripTags(stripCdata(text))).replace(/\s+/g, " ").trim();
}

function truncate(text, max) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function toInt(value) {
  const n = Number.parseInt(String(value ?? "").replace(/,/g, ""), 10);
  return Number.isNaN(n) ? 0 : n;
}

function esc(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, " ")
    .trim();
}

function mdLink(text, url) {
  const label = esc(text).replace(/\[/g, "\\[").replace(/\]/g, "\\]");
  return `[${label}](${url})`;
}

/* ---------- AgentsLLM (focus source) ---------- */

function extractAgentsLlmCards(html, heading) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headingMatch = new RegExp(`<h2[^>]*>\\s*${escaped}\\s*</h2>`, "i").exec(html);
  if (!headingMatch) return [];
  const after = html.slice(headingMatch.index + headingMatch[0].length);
  const nextHeading = after.search(/<h2[\s>]/i);
  const section = nextHeading >= 0 ? after.slice(0, nextHeading) : after;
  return section.split('data-slot="card"').slice(1);
}

function parseAgentsLlmCard(card, section, sectionLabel) {
  const slug = (card.match(/href="\/skill\/([^"]+)"/) || [])[1] || "";
  if (!slug) return null;
  const name = clean((card.match(/data-slot="card-title"[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/) || [])[1] || "");
  if (!name) return null;
  const owner = clean((card.match(/text-xs text-muted-foreground">by[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/) || [])[1] || "");
  const description = truncate(
    clean((card.match(/data-slot="card-description"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || ""),
    180
  );
  const stars = toInt(((card.match(/lucide-star[\s\S]*?<\/svg><span>([\d,]+)<\/span>/) || [])[1] || "0"));
  const forks = toInt(((card.match(/lucide-git-fork[\s\S]*?<\/svg><span>([\d,]+)<\/span>/) || [])[1] || "0"));
  const language = clean((card.match(/rounded-full bg-primary"><\/span><span>([^<]+)<\/span>/) || [])[1] || "");
  const badges = [...card.matchAll(/<span data-slot="badge"[^>]*>([^<]+)<\/span>/g)].map((m) => clean(m[1]));
  const category = badges[0] || "—";
  const topics = badges.slice(1, 5);

  const shieldIndex = card.search(/lucide-shield/);
  const shieldIcon = (card.match(/lucide-shield(?:-check|-alert)?/) || [""])[0];
  let security = { label: "待扫描", level: "pending" };
  if (shieldIndex >= 0) {
    const before = card.slice(Math.max(0, shieldIndex - 900), shieldIndex);
    const badgeMatch = before.match(/<span data-slot="badge" class="([^"]*)"[^>]*>((?:(?!<\/span>)[\s\S])*)$/);
    const badgeClass = badgeMatch ? badgeMatch[1] : "";
    if (badgeClass.includes("bg-destructive")) security = { label: "未通过", level: "failed" };
    else if (shieldIcon.includes("shield-check")) security = { label: "通过", level: "passed" };
    else if (shieldIcon.includes("shield-alert")) security = { label: "审计异常", level: "warning" };
  }

  return {
    slug,
    name,
    owner,
    url: `https://agentsllm.dev/skill/${slug}`,
    description,
    stars,
    forks,
    language: language || "—",
    category,
    topics,
    security,
    section,
    sectionLabel
  };
}

function parseAgentsLlm(html) {
  const sections = [
    { heading: "Trending Skills", section: "trending", sectionLabel: "热门" },
    { heading: "New This Week", section: "new", sectionLabel: "本周新" }
  ];
  const items = [];
  const seen = new Set();
  for (const entry of sections) {
    const cards = extractAgentsLlmCards(html, entry.heading);
    for (const card of cards) {
      const item = parseAgentsLlmCard(card, entry.section, entry.sectionLabel);
      if (!item || seen.has(item.slug)) continue;
      seen.add(item.slug);
      items.push(item);
      if (items.length >= limits.agentsllm) return items;
    }
  }
  return items;
}

/* ---------- Product Hunt ---------- */

function parseProductHunt(xml) {
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
  const items = [];

  for (const block of entries) {
    const title = decodeEntities((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").trim();
    const linkMatch =
      block.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/) || block.match(/<link[^>]*href="([^"]+)"/);
    const url = decodeEntities(linkMatch ? linkMatch[1] : "");
    const contentRaw = (block.match(/<content[^>]*>([\s\S]*?)<\/content>/) || [])[1] || "";
    const author = decodeEntities((block.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>/) || [])[1] || "").trim();
    const contentHtml = decodeEntities(contentRaw);
    const firstParagraph = (contentHtml.match(/<p[^>]*>([\s\S]*?)<\/p>/i) || [])[1] || contentHtml;
    const tagline = clean(firstParagraph);

    if (!title || !/^https?:\/\//i.test(url)) continue;
    items.push({ title, url, tagline: truncate(tagline, 160), author });
    if (items.length >= limits.ph) break;
  }

  return items;
}

/* ---------- GitHub Trending ---------- */

function parseGithubTrending(html) {
  const blocks = html.split('<article class="Box-row">').slice(1);
  const items = [];

  for (const block of blocks) {
    const repoMatch = block.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="\/([^"/]+\/[^"/]+)"/);
    if (!repoMatch) continue;
    const repo = repoMatch[1];

    const descRaw = (block.match(/<p[^>]*class="[^"]*col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || "";
    const language =
      clean((block.match(/itemprop="programmingLanguage">([\s\S]*?)<\/span>/) || [])[1] || "") || "Other";
    const starsToday = toInt((block.match(/([\d,]+)\s*stars today/) || [])[1] || "0");
    const starMatch = block.match(/href="\/[^"]+\/stargazers"[\s\S]*?<\/svg>\s*([\d,]+)\s*<\/a>/);
    const forkMatch = block.match(/href="\/[^"]+\/forks"[\s\S]*?<\/svg>\s*([\d,]+)\s*<\/a>/);

    items.push({
      repo,
      url: `https://github.com/${repo}`,
      description: truncate(clean(descRaw), 180) || "No description provided.",
      language,
      stars: toInt(starMatch ? starMatch[1] : "0"),
      forks: toInt(forkMatch ? forkMatch[1] : "0"),
      starsToday,
      trendingRank: items.length + 1
    });
  }

  return items;
}

/**
 * Enrich and rank every GitHub Trending candidate collected from the daily page.
 *   - isNew/status: compare against the previous digest's GitHub snapshot;
 *     without a snapshot every repo is "首次记录" and never claimed as new.
 *   - fastestGrowing: sort by GitHub's "stars today" descending (growthRank).
 *   - hottest: keep GitHub Trending's official page rank ascending.
 *   - newProjects: newly listed repos, fastest-growing first.
 * Each board is capped at `boardLimit` (default 15, target >= 10 when data
 * allows); all `collected` candidates (up to `limit`) are returned for the
 * full table and hotspot index.
 */
function selectGithubTrending(
  items,
  previousRepos = new Set(),
  { limit = 25, boardLimit = 15 } = {}
) {
  const seen = previousRepos instanceof Set ? previousRepos : new Set(previousRepos || []);
  const hasBaseline = seen.size > 0;
  const maxCollected = Number.isInteger(limit) ? Math.max(0, limit) : 25;
  const maxBoard = Number.isInteger(boardLimit) ? Math.max(0, boardLimit) : 15;

  const collected = items
    .slice(0, maxCollected)
    .map((item, index) => {
      const isNew = hasBaseline && !seen.has(String(item.repo || "").toLowerCase());
      return {
        ...item,
        trendingRank: Number.isInteger(item.trendingRank) ? item.trendingRank : index + 1,
        isNew,
        status: !hasBaseline ? "首次记录" : isNew ? "新增" : "在榜"
      };
    })
    .sort((a, b) => a.trendingRank - b.trendingRank || b.starsToday - a.starsToday);

  const byGrowth = (a, b) =>
    b.starsToday - a.starsToday ||
    b.stars - a.stars ||
    a.trendingRank - b.trendingRank ||
    String(a.repo).localeCompare(String(b.repo));
  const growthOrdered = [...collected].sort(byGrowth);
  growthOrdered.forEach((item, index) => {
    item.growthRank = index + 1;
  });

  const fastestGrowing = growthOrdered.slice(0, maxBoard);
  const hottest = collected.slice(0, maxBoard);
  const newProjects = growthOrdered.filter((item) => item.isNew).slice(0, maxBoard);

  return {
    collected,
    boards: { newProjects, fastestGrowing, hottest },
    meta: {
      baselineAvailable: hasBaseline,
      baselineCount: seen.size,
      candidateCount: items.length,
      collectedCount: collected.length,
      limit: maxCollected,
      boardLimit: maxBoard,
      newCount: collected.filter((item) => item.isNew).length,
      returningCount: hasBaseline ? collected.filter((item) => !item.isNew).length : 0,
      boardCounts: {
        newProjects: newProjects.length,
        fastestGrowing: fastestGrowing.length,
        hottest: hottest.length
      }
    }
  };
}

/** Load GitHub repos from the latest earlier digest that has a GitHub section. */
function loadPreviousGithubDigest(digestsDir, today) {
  if (!fs.existsSync(digestsDir)) return { date: "", repos: new Set() };
  const files = fs
    .readdirSync(digestsDir)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.md$/.test(name))
    .filter((name) => name.slice(0, 10) < today)
    .sort()
    .reverse();

  for (const name of files) {
    try {
      const date = name.slice(0, 10);
      const markdown = fs.readFileSync(path.join(digestsDir, name), "utf8");
      const repos = new Set(
        parseDigestItems(date, markdown)
          .filter((item) => item.source === "github")
          .map((item) => String(item.title || "").trim().toLowerCase())
          .filter(Boolean)
      );
      if (repos.size) return { date, repos };
    } catch {
      /* try the next earlier digest */
    }
  }
  return { date: "", repos: new Set() };
}

/* ---------- Hacker News ---------- */

async function collectHackerNews() {
  const topIds = JSON.parse(
    await fetchText("https://hacker-news.firebaseio.com/v0/topstories.json", { accept: "application/json" })
  );
  const candidates = Array.isArray(topIds) ? topIds.slice(0, Math.max(limits.hn * 3, 20)) : [];
  const settled = await Promise.allSettled(
    candidates.map(async (id) => {
      const raw = await fetchText(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, {
        accept: "application/json",
        timeout: 15000
      });
      return JSON.parse(raw);
    })
  );

  const items = [];
  for (const result of settled) {
    const item = result.status === "fulfilled" ? result.value : null;
    if (!item || !item.title || item.type !== "story") continue;
    let domain = "news.ycombinator.com";
    if (item.url) {
      try {
        domain = new URL(item.url).hostname.replace(/^www\./, "");
      } catch {
        domain = "news.ycombinator.com";
      }
    }
    items.push({
      id: item.id,
      title: item.title,
      url: item.url || `https://news.ycombinator.com/item?id=${item.id}`,
      hnUrl: `https://news.ycombinator.com/item?id=${item.id}`,
      domain,
      score: item.score || 0,
      comments: item.descendants || 0
    });
    if (items.length >= limits.hn) break;
  }

  return items;
}

/* ---------- Hugging Face ---------- */

function parseHuggingFaceModels(jsonText) {
  let list;
  try {
    list = JSON.parse(jsonText);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];

  const items = [];
  for (const model of list) {
    const id = model && (model.id || model.modelId || model.name);
    if (!id) continue;
    const tags = Array.isArray(model.tags) ? model.tags.filter((tag) => typeof tag === "string") : [];
    items.push({
      id: String(id),
      url: `https://huggingface.co/${id}`,
      likes: toInt(model.likes),
      downloads: toInt(model.downloads),
      task: String(model.pipeline_tag || model.task || "—"),
      tags: tags.slice(0, 3)
    });
    if (items.length >= limits.hf) break;
  }
  return items;
}

function parseHuggingFacePapers(jsonText) {
  let list;
  try {
    list = JSON.parse(jsonText);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];

  const items = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const paper = entry.paper && typeof entry.paper === "object" ? entry.paper : entry;
    const rawId = String(paper.id || entry.id || entry.paperId || "").trim();
    const title = truncate(clean(entry.title || paper.title || ""), 160);
    if (!title) continue;
    const date = String(entry.publishedAt || paper.publishedAt || "").slice(0, 10);
    items.push({
      id: rawId || title,
      title,
      url: `https://huggingface.co/papers/${rawId || ""}`,
      summary: truncate(clean(paper.summary || entry.summary || entry.ai_summary || ""), 180),
      upvotes: Math.max(toInt(entry.upvotes), toInt(paper.upvotes)),
      date
    });
    if (items.length >= limits.papers) break;
  }
  return items;
}

/* ---------- AI news (RSS) ---------- */

function parseNewsRss(xml) {
  const blocks = [...String(xml ?? "").matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  const items = [];

  for (const block of blocks) {
    const title = truncate(clean((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ""), 160);
    const url = clean((block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || "");
    if (!title || !/^https?:\/\//i.test(url)) continue;
    const summary = truncate(clean((block.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || ""), 200);
    const author = clean((block.match(/<dc:creator>([\s\S]*?)<\/dc:creator>/) || [])[1] || "");
    const publishedAt = clean((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || "");
    items.push({ title, url, summary, author, publishedAt });
    if (items.length >= limits.news) break;
  }
  return items;
}

export {
  parseAgentsLlm,
  parseGithubTrending,
  selectGithubTrending,
  parseHuggingFaceModels,
  parseHuggingFacePapers,
  parseNewsRss
};

/* ---------- formatting ---------- */

function languageDistribution(ghItems) {
  const counts = new Map();
  for (const item of ghItems) {
    counts.set(item.language, (counts.get(item.language) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([lang, count]) => `${lang} ×${count}`)
    .join(" · ");
}

function sourceLabel(ok) {
  return ok ? "✅" : "⚠️ 抓取失败";
}

function buildDigest({ date, generatedAt, data, status, githubMeta, githubBoards }) {
  const { agentsllm, ph, gh, hn, hf, papers, news } = data;
  const lines = [];

  lines.push("---");
  lines.push(`date: ${date}`);
  lines.push(`generated_at: ${generatedAt}`);
  lines.push(
    "sources: [agentsllm, producthunt, github-trending, hacker-news, huggingface-models, huggingface-papers, techcrunch-ai]"
  );
  lines.push(
    `counts: { agentsllm: ${agentsllm.length}, producthunt: ${ph.length}, github_trending: ${gh.length}, hacker_news: ${hn.length}, hf_models: ${hf.length}, hf_papers: ${papers.length}, ai_news: ${news.length} }`
  );
  lines.push("---");
  lines.push("");
  lines.push(`# 每日趋势日报 · ${date}`);
  lines.push("");
  lines.push(
    `> 自动采集并整理自 **AgentsLLM（重点关注）**、Product Hunt、GitHub Trending、Hacker News、Hugging Face 与 TechCrunch AI · 生成时间 ${generatedAt.replace("T", " ").slice(0, 16)} UTC · [返回索引](README.md)`
  );
  lines.push("");

  /* 今日速览 */
  lines.push("## 今日速览");
  lines.push("");
  if (agentsllm.length) {
    const top = agentsllm.find((item) => item.section === "trending") || agentsllm[0];
    const fresh = agentsllm.find((item) => item.section === "new");
    lines.push(
      `- **AgentsLLM（重点关注）**：${mdLink(top.name, top.url)}（${esc(top.owner)} · ${top.stars.toLocaleString("en-US")} stars · ${esc(top.language)} · ${esc(top.security.label)}）领跑热门 Skills${fresh ? `；本周新上架 ${mdLink(fresh.name, fresh.url)}（${fresh.stars.toLocaleString("en-US")} stars）` : ""}`
    );
  } else {
    lines.push("- **AgentsLLM（重点关注）**：今日数据抓取失败，请稍后重试。");
  }
  if (ph.length) {
    const top = ph[0];
    lines.push(`- **Product Hunt**：${mdLink(top.title, top.url)} 领跑今日榜单——${esc(top.tagline)}`);
  } else {
    lines.push("- **Product Hunt**：今日数据抓取失败，请稍后重试。");
  }
  if (gh.length) {
    const topHot = [...gh].sort((a, b) => a.trendingRank - b.trendingRank)[0];
    const topGrowth = [...gh].sort(
      (a, b) => b.starsToday - a.starsToday || a.trendingRank - b.trendingRank
    )[0];
    const dist = languageDistribution(gh);
    const baselineAvailable = Boolean(githubMeta && githubMeta.baselineAvailable);
    const ghNewCount = gh.filter((item) => item.isNew).length;
    const newPart = baselineAvailable
      ? `（较上一份日报新增上榜 ${ghNewCount} 个）`
      : "（首次记录，暂无历史快照对比）";
    lines.push(
      `- **GitHub Trending**：官方热度榜首 ${mdLink(topHot.repo, topHot.url)}（今日 +${topHot.starsToday.toLocaleString("en-US")} stars）；增长最快 ${mdLink(topGrowth.repo, topGrowth.url)}（今日 +${topGrowth.starsToday.toLocaleString("en-US")} stars）${newPart}${dist ? `；语言分布：${dist}` : ""}`
    );
  } else {
    lines.push("- **GitHub Trending**：今日数据抓取失败，请稍后重试。");
  }
  if (hn.length) {
    const top = [...hn].sort((a, b) => b.score - a.score)[0];
    lines.push(
      `- **Hacker News**：${mdLink(top.title, top.url)} 热度最高（${top.score} points · ${top.comments} comments）`
    );
  } else {
    lines.push("- **Hacker News**：今日数据抓取失败，请稍后重试。");
  }
  if (hf.length) {
    const top = hf[0];
    lines.push(
      `- **Hugging Face 模型**：${mdLink(top.id, top.url)} 趋势居前（${top.likes.toLocaleString("en-US")} likes · ${top.downloads.toLocaleString("en-US")} 次下载）`
    );
  } else {
    lines.push("- **Hugging Face 模型**：今日数据抓取失败，请稍后重试。");
  }
  if (papers.length) {
    const top = [...papers].sort((a, b) => b.upvotes - a.upvotes)[0];
    lines.push(`- **Hugging Face 论文**：${mdLink(top.title, top.url)} 获 ${top.upvotes} upvotes`);
  } else {
    lines.push("- **Hugging Face 论文**：今日数据抓取失败，请稍后重试。");
  }
  if (news.length) {
    const top = news[0];
    lines.push(`- **TechCrunch AI**：${mdLink(top.title, top.url)}`);
  } else {
    lines.push("- **TechCrunch AI**：今日数据抓取失败，请稍后重试。");
  }
  lines.push(
    `- **数据源状态**：AgentsLLM ${sourceLabel(status.agentsllm)} · Product Hunt ${sourceLabel(status.ph)} · GitHub Trending ${sourceLabel(status.gh)} · Hacker News ${sourceLabel(status.hn)} · Hugging Face 模型 ${sourceLabel(status.hf)} · HF 论文 ${sourceLabel(status.papers)} · TechCrunch AI ${sourceLabel(status.news)}`
  );
  lines.push("");

  /* AgentsLLM — focus source */
  lines.push("## AgentsLLM · 热门 Skills（重点关注）");
  lines.push("");
  if (agentsllm.length) {
    lines.push(
      "> **重点关注信息源**：[AgentsLLM](https://agentsllm.dev/) 是收录 GitHub 开源 AI Agent Skills / MCP Servers 的目录站，每条技能标注安全扫描状态。本节采集首页 **Trending Skills（热门）** 与 **New This Week（本周新）** 卡片，按站点展示顺序去重合并。"
    );
    lines.push("");
    lines.push("| # | Skill | 分类 / 榜单 | 描述 | Stars | 安全 | 作者 |");
    lines.push("| ---: | --- | --- | --- | ---: | --- | --- |");
    agentsllm.forEach((item, index) => {
      const category = [item.category, item.sectionLabel].filter(Boolean).join(" · ");
      lines.push(
        `| ${index + 1} | ${mdLink(item.name, item.url)} | ${esc(category)} | ${esc(item.description)} | ${item.stars.toLocaleString("en-US")} | ${esc(item.security.label)} | ${esc(item.owner)} |`
      );
    });
  } else {
    lines.push("_今日 AgentsLLM 数据抓取失败。_");
  }
  lines.push("");

  /* Product Hunt */
  lines.push("## Product Hunt · 今日热门");
  lines.push("");
  if (ph.length) {
    lines.push("| # | 产品 | 一句话介绍 | 链接 |");
    lines.push("| ---: | --- | --- | --- |");
    ph.forEach((item, index) => {
      const link = `${mdLink("查看", item.url)}${item.author ? ` · by ${esc(item.author)}` : ""}`;
      lines.push(`| ${index + 1} | **${esc(item.title)}** | ${esc(item.tagline)} | ${link} |`);
    });
  } else {
    lines.push("_今日 Product Hunt 数据抓取失败。_");
  }
  lines.push("");

  /* GitHub Trending */
  lines.push("## GitHub Trending · 今日热门仓库");
  lines.push("");
  if (gh.length) {
    const meta = githubMeta || {};
    const boards = githubBoards || {};
    const collected = meta.collectedCount || gh.length;
    const boardLimit = meta.boardLimit || 15;
    const baselineText = meta.previousDate
      ? `对比上一份日报（${meta.previousDate}，GitHub 快照 ${meta.baselineCount || 0} 个）`
      : "暂无上一份日报可对比，本次按「首次记录」保存基线";
    lines.push(
      `> **采集口径**：GitHub Trending daily 页面候选 ${meta.candidateCount || collected} 个，实际采集 ${collected} 个（上限 ${meta.limit || collected}）；${baselineText}。**新增项目**＝相对上一份日报首次上榜；**增长最快**＝按页面「stars today」今日新增 Stars 降序；**今日最火**＝按 GitHub Trending 官方排名升序。三个榜单每榜最多展示 ${boardLimit} 个（实际数据不足时展示实际数量）。`
    );
    lines.push("");
    lines.push("| 官方排名 | 仓库 | 状态 | 语言 | 总 Stars | 今日新增 | 简介 |");
    lines.push("| ---: | --- | --- | --- | ---: | ---: | --- |");
    gh.forEach((item, index) => {
      const statusText = item.status || (item.isNew ? "新增" : "在榜");
      lines.push(
        `| ${item.trendingRank || index + 1} | ${mdLink(item.repo, item.url)} | ${esc(statusText)} | ${esc(item.language)} | ${item.stars.toLocaleString("en-US")} | +${item.starsToday.toLocaleString("en-US")} | ${esc(item.description)} |`
      );
    });
    lines.push("");
    lines.push(`**语言分布**：${languageDistribution(gh)}`);
    lines.push("");

    const newProjects = Array.isArray(boards.newProjects) ? boards.newProjects : [];
    const fastestGrowing = Array.isArray(boards.fastestGrowing) ? boards.fastestGrowing : [];
    const hottest = Array.isArray(boards.hottest) ? boards.hottest : [];

    const newSuffix =
      meta.newCount > newProjects.length
        ? `，本次共新增 ${meta.newCount} 个，按增长展示前 ${newProjects.length} 个`
        : "";
    lines.push(`### 新增项目（${newProjects.length} 个${newSuffix}）`);
    lines.push("");
    if (newProjects.length) {
      newProjects.forEach((item, index) => {
        lines.push(
          `${index + 1}. ${mdLink(item.repo, item.url)} — 今日 +${item.starsToday.toLocaleString("en-US")} stars · 总 ${item.stars.toLocaleString("en-US")} stars · 官方 #${item.trendingRank} · ${esc(item.language)}`
        );
      });
    } else if (meta.baselineAvailable) {
      lines.push(
        `_对比上一份日报（${meta.previousDate || "上一份"}）未发现新增上榜仓库；不以在榜项目填充新增榜。_`
      );
    } else {
      lines.push(
        `_暂无上一份日报作为对比基线，本次仅将 ${collected} 个候选记录为「首次记录」，不判定为新增；下一次采集起可比较新增上榜。_`
      );
    }
    lines.push("");

    lines.push(`### 增长最快（展示 ${fastestGrowing.length} 个，按今日新增 Stars 降序）`);
    lines.push("");
    if (fastestGrowing.length) {
      fastestGrowing.forEach((item, index) => {
        lines.push(
          `${index + 1}. ${mdLink(item.repo, item.url)} — 今日 +${item.starsToday.toLocaleString("en-US")} stars · 总 ${item.stars.toLocaleString("en-US")} stars · 官方 #${item.trendingRank} · ${esc(item.language)}`
        );
      });
    } else {
      lines.push("_暂无 GitHub Trending 数据。_");
    }
    lines.push("");

    const hotNote =
      collected > hottest.length ? `，候选共 ${collected} 个` : `，已覆盖全部 ${collected} 个候选`;
    lines.push(`### 今日最火（展示 ${hottest.length} 个，按官方 Trending 排名${hotNote}）`);
    lines.push("");
    if (hottest.length) {
      hottest.forEach((item, index) => {
        lines.push(
          `${index + 1}. ${mdLink(item.repo, item.url)} — 官方 #${item.trendingRank} · 今日 +${item.starsToday.toLocaleString("en-US")} stars · 总 ${item.stars.toLocaleString("en-US")} stars · ${esc(item.language)}`
        );
      });
    } else {
      lines.push("_暂无 GitHub Trending 数据。_");
    }
  } else {
    lines.push("_今日 GitHub Trending 数据抓取失败。_");
  }
  lines.push("");

  /* Hacker News */
  lines.push("## Hacker News · 热门讨论");
  lines.push("");
  if (hn.length) {
    lines.push("| # | 标题 | 热度 | 讨论 | 来源 |");
    lines.push("| ---: | --- | ---: | ---: | --- |");
    hn.forEach((item, index) => {
      lines.push(
        `| ${index + 1} | ${mdLink(item.title, item.url)} | ${item.score} | ${mdLink(`${item.comments} 条`, item.hnUrl)} | ${esc(item.domain)} |`
      );
    });
  } else {
    lines.push("_今日 Hacker News 数据抓取失败。_");
  }
  lines.push("");

  /* Hugging Face Models */
  lines.push("## Hugging Face · 热门模型");
  lines.push("");
  if (hf.length) {
    lines.push("| # | 模型 | 任务 | Likes | 下载量 |");
    lines.push("| ---: | --- | --- | ---: | ---: |");
    hf.forEach((item, index) => {
      lines.push(
        `| ${index + 1} | ${mdLink(item.id, item.url)} | ${esc(item.task)} | ${item.likes.toLocaleString("en-US")} | ${item.downloads.toLocaleString("en-US")} |`
      );
    });
  } else {
    lines.push("_今日 Hugging Face 热门模型数据抓取失败。_");
  }
  lines.push("");

  /* Hugging Face Papers */
  lines.push("## Hugging Face · 每日论文");
  lines.push("");
  if (papers.length) {
    lines.push("| # | 论文 | Upvotes | 日期 | 摘要 |");
    lines.push("| ---: | --- | ---: | --- | --- |");
    papers.forEach((item, index) => {
      lines.push(
        `| ${index + 1} | ${mdLink(item.title, item.url)} | ${item.upvotes} | ${esc(item.date || "—")} | ${esc(item.summary)} |`
      );
    });
  } else {
    lines.push("_今日 Hugging Face 每日论文数据抓取失败。_");
  }
  lines.push("");

  /* AI news */
  lines.push("## AI 新闻 · TechCrunch");
  lines.push("");
  if (news.length) {
    lines.push("| # | 标题 | 摘要 | 作者 |");
    lines.push("| ---: | --- | --- | --- |");
    news.forEach((item, index) => {
      lines.push(`| ${index + 1} | ${mdLink(item.title, item.url)} | ${esc(item.summary)} | ${esc(item.author)} |`);
    });
  } else {
    lines.push("_今日 TechCrunch AI 新闻数据抓取失败。_");
  }
  lines.push("");

  lines.push("---");
  lines.push("");
  lines.push(
    `_本文件由 GitHub Actions 自动生成于 ${generatedAt}，数据来源：[AgentsLLM](https://agentsllm.dev/)、[Product Hunt](https://www.producthunt.com/)、[GitHub Trending](https://github.com/trending)、[Hacker News](https://news.ycombinator.com/)、[Hugging Face](https://huggingface.co/)、[TechCrunch AI](https://techcrunch.com/category/artificial-intelligence/)。_`
  );
  lines.push("");

  return lines.join("\n");
}

/* ---------- main ---------- */

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const generatedAt = new Date().toISOString();

  const results = await Promise.allSettled(
    SOURCES.map(async (source) => {
      const raw = await fetchText(source.url, { accept: source.accept });
      if (source.key === "agentsllm") return parseAgentsLlm(raw);
      if (source.key === "ph") return parseProductHunt(raw);
      if (source.key === "gh") return parseGithubTrending(raw);
      if (source.key === "hn") return collectHackerNews();
      if (source.key === "hf") return parseHuggingFaceModels(raw);
      if (source.key === "papers") return parseHuggingFacePapers(raw);
      return parseNewsRss(raw);
    })
  );

  const keys = SOURCES.map((source) => source.key);
  const data = Object.fromEntries(keys.map((key) => [key, []]));
  const status = Object.fromEntries(keys.map((key) => [key, false]));
  const previousGithub = loadPreviousGithubDigest(outDir, today);
  let githubMeta = null;
  let githubBoards = null;

  results.forEach((result, index) => {
    const key = keys[index];
    const label = SOURCES[index].label;
    if (result.status === "fulfilled" && result.value.length && key === "gh") {
      const candidates = result.value;
      const ranked = selectGithubTrending(candidates, previousGithub.repos, {
        limit: limits.gh,
        boardLimit: limits.ghBoard
      });
      githubBoards = ranked.boards;
      githubMeta = {
        comparedWith: previousGithub.date || null,
        previousDate: previousGithub.date || "",
        ...ranked.meta
      };
      data[key] = ranked.collected;
      status[key] = ranked.collected.length > 0;
      console.log(
        `${label}: collected ${ranked.collected.length}/${candidates.length} candidates; new ${ranked.meta.newCount}, returning ${ranked.meta.returningCount}${previousGithub.date ? ` vs ${previousGithub.date} (${ranked.meta.baselineCount} repos)` : " (no baseline)"}; boards new=${ranked.meta.boardCounts.newProjects}, growth=${ranked.meta.boardCounts.fastestGrowing}, hot=${ranked.meta.boardCounts.hottest}`
      );
    } else if (result.status === "fulfilled" && result.value.length) {
      data[key] = result.value;
      status[key] = true;
      console.log(`${label}: ${result.value.length} items`);
    } else {
      const reason = result.status === "rejected" ? result.reason.message : "no items parsed";
      console.warn(`${label}: FAILED (${reason})`);
    }
  });

  const markdown = buildDigest({ date: today, generatedAt, data, status, githubMeta, githubBoards });
  const outFile = path.join(outDir, `${today}.md`);
  fs.writeFileSync(outFile, markdown, "utf8");
  console.log(`written: ${path.relative(root, outFile)}`);

  // Rebuild digests/README.md + digests/trends-data.js and prune expired digests.
  const built = buildTrendsIndex({ digestsDir: outDir, today, retentionDays: 30 });
  console.log(`hotspot data: ${built.kept.length} digests, ${built.payload.items.length} items`);
  console.log(`written: ${path.relative(root, built.readmeFile)}`);
  console.log(`written: ${path.relative(root, built.dataFile)}`);
  if (built.removed.length) console.log(`removed expired digests: ${built.removed.join(", ")}`);

  if (rawOut) {
    const rawPath = path.resolve(root, rawOut);
    fs.mkdirSync(path.dirname(rawPath), { recursive: true });
    const raw = { date: today, generatedAt, limits, status, githubStrategy: githubMeta, githubBoards, data };
    fs.writeFileSync(rawPath, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
    console.log(`written: ${rawPath}`);
  }

  if (!keys.some((key) => status[key])) {
    console.error("All sources failed; digest contains warnings only.");
    process.exit(1);
  }
}

if (path.resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`collect-trends crashed: ${error.message}`);
    process.exit(1);
  });
}
