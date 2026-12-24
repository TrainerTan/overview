#!/usr/bin/env node
/**
 * Collect and organize daily trending info from Product Hunt, GitHub Trending,
 * Hacker News, Hugging Face and TechCrunch AI, then write a Markdown digest,
 * the digest index and hotspot data (deleting digests outside the rolling window).
 *
 * Usage:
 *   node scripts/collect-trends.mjs [--out-dir digests] [--date YYYY-MM-DD]
 *                                   [--ph-limit 10] [--gh-limit 10] [--hn-limit 8]
 *                                   [--hf-limit 8] [--paper-limit 6] [--news-limit 8]
 *                                   [--raw-out <path>]
 *
 * Sources: Product Hunt, GitHub Trending (new entries first, fastest-growing,
 * top 10), Hacker News, Hugging Face trending models, Hugging Face daily papers
 * and TechCrunch AI news.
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
  ph: clampInt(arg("--ph-limit", "10"), 1, 20, 10),
  gh: clampInt(arg("--gh-limit", "10"), 1, 25, 10),
  hn: clampInt(arg("--hn-limit", "8"), 1, 20, 8),
  hf: clampInt(arg("--hf-limit", "8"), 1, 20, 8),
  papers: clampInt(arg("--paper-limit", "6"), 1, 20, 6),
  news: clampInt(arg("--news-limit", "8"), 1, 20, 8)
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const SOURCES = [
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
 * Pick GitHub Trending projects with the "新增 / 增长快 / 前 10" strategy:
 *   1. projects newly listed versus the previous digest come first;
 *   2. within each group, higher stars gained today ranks first;
 *   3. keep at most `limit` projects; when fewer than `limit` are new,
 *      the fastest-growing returning projects fill the remaining slots.
 * The selected projects are returned in growth order (stars gained today).
 */
function selectGithubTrending(items, previousRepos = new Set(), limit = 10) {
  const seen = previousRepos instanceof Set ? previousRepos : new Set(previousRepos || []);
  const enriched = items.map((item, index) => ({
    ...item,
    trendingRank: Number.isInteger(item.trendingRank) ? item.trendingRank : index + 1,
    isNew: !seen.has(String(item.repo || "").toLowerCase())
  }));
  const byGrowth = (a, b) =>
    b.starsToday - a.starsToday ||
    b.stars - a.stars ||
    a.trendingRank - b.trendingRank;
  const fresh = enriched.filter((item) => item.isNew).sort(byGrowth);
  const returning = enriched.filter((item) => !item.isNew).sort(byGrowth);
  return [...fresh, ...returning].slice(0, Math.max(0, limit)).sort(byGrowth);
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

function buildDigest({ date, generatedAt, data, status, githubMeta }) {
  const { ph, gh, hn, hf, papers, news } = data;
  const lines = [];

  lines.push("---");
  lines.push(`date: ${date}`);
  lines.push(`generated_at: ${generatedAt}`);
  lines.push(
    "sources: [producthunt, github-trending, hacker-news, huggingface-models, huggingface-papers, techcrunch-ai]"
  );
  lines.push(
    `counts: { producthunt: ${ph.length}, github_trending: ${gh.length}, hacker_news: ${hn.length}, hf_models: ${hf.length}, hf_papers: ${papers.length}, ai_news: ${news.length} }`
  );
  lines.push("---");
  lines.push("");
  lines.push(`# 每日趋势日报 · ${date}`);
  lines.push("");
  lines.push(
    `> 自动采集并整理自 Product Hunt、GitHub Trending、Hacker News、Hugging Face 与 TechCrunch AI · 生成时间 ${generatedAt.replace("T", " ").slice(0, 16)} UTC · [返回索引](README.md)`
  );
  lines.push("");

  /* 今日速览 */
  lines.push("## 今日速览");
  lines.push("");
  if (ph.length) {
    const top = ph[0];
    lines.push(`- **Product Hunt**：${mdLink(top.title, top.url)} 领跑今日榜单——${esc(top.tagline)}`);
  } else {
    lines.push("- **Product Hunt**：今日数据抓取失败，请稍后重试。");
  }
  if (gh.length) {
    const top = gh[0];
    const dist = languageDistribution(gh);
    const ghNewCount = gh.filter((item) => item.isNew).length;
    lines.push(
      `- **GitHub Trending**：${mdLink(top.repo, top.url)} 以今日 +${top.starsToday.toLocaleString("en-US")} stars 增速领跑${ghNewCount ? `（新增上榜 ${ghNewCount} 个）` : ""}${dist ? `；语言分布：${dist}` : ""}`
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
    `- **数据源状态**：Product Hunt ${sourceLabel(status.ph)} · GitHub Trending ${sourceLabel(status.gh)} · Hacker News ${sourceLabel(status.hn)} · Hugging Face 模型 ${sourceLabel(status.hf)} · HF 论文 ${sourceLabel(status.papers)} · TechCrunch AI ${sourceLabel(status.news)}`
  );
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
    const newCount = gh.filter((item) => item.isNew).length;
    lines.push("| # | 仓库 | 状态 | 语言 | 总 Stars | 今日新增 | 简介 |");
    lines.push("| ---: | --- | --- | --- | ---: | ---: | --- |");
    gh.forEach((item, index) => {
      lines.push(
        `| ${index + 1} | ${mdLink(item.repo, item.url)} | ${item.isNew ? "新增" : "在榜"} | ${esc(item.language)} | ${item.stars.toLocaleString("en-US")} | +${item.starsToday.toLocaleString("en-US")} | ${esc(item.description)} |`
      );
    });
    lines.push("");
    const strategy = [];
    strategy.push(
      githubMeta && githubMeta.previousDate
        ? `对比上一份日报（${githubMeta.previousDate}）`
        : "未找到上一份日报，按首次记录处理"
    );
    if (githubMeta && githubMeta.candidateCount) strategy.push(`候选 ${githubMeta.candidateCount} 个`);
    strategy.push("新增优先");
    strategy.push("按今日新增 Stars 降序（增长快）");
    strategy.push(`取前 ${(githubMeta && githubMeta.limit) || gh.length}`);
    lines.push(
      `**收集策略**：${strategy.join("；")}。本日新增 ${newCount} 个、在榜 ${gh.length - newCount} 个。`
    );
    lines.push("");
    lines.push(`**语言分布**：${languageDistribution(gh)}`);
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
    `_本文件由 GitHub Actions 自动生成于 ${generatedAt}，数据来源：[Product Hunt](https://www.producthunt.com/)、[GitHub Trending](https://github.com/trending)、[Hacker News](https://news.ycombinator.com/)、[Hugging Face](https://huggingface.co/)、[TechCrunch AI](https://techcrunch.com/category/artificial-intelligence/)。_`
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

  results.forEach((result, index) => {
    const key = keys[index];
    const label = SOURCES[index].label;
    if (result.status === "fulfilled" && result.value.length && key === "gh") {
      const candidates = result.value;
      const selected = selectGithubTrending(candidates, previousGithub.repos, limits.gh);
      data[key] = selected;
      status[key] = selected.length > 0;
      githubMeta = {
        comparedWith: previousGithub.date || null,
        previousDate: previousGithub.date || "",
        candidateCount: candidates.length,
        limit: limits.gh,
        newCount: selected.filter((item) => item.isNew).length
      };
      console.log(
        `${label}: ${selected.length} items (${githubMeta.newCount} new / ${candidates.length} candidates${previousGithub.date ? ` vs ${previousGithub.date}` : ""})`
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

  const markdown = buildDigest({ date: today, generatedAt, data, status, githubMeta });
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
    const raw = { date: today, generatedAt, limits, status, githubStrategy: githubMeta, data };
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
