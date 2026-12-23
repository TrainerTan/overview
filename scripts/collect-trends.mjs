#!/usr/bin/env node
/**
 * Collect and organize daily trending info from Product Hunt, GitHub Trending
 * and Hacker News, then write a Markdown digest plus an index.
 *
 * Usage:
 *   node scripts/collect-trends.mjs [--out-dir digests] [--date YYYY-MM-DD]
 *                                   [--ph-limit 10] [--gh-limit 10] [--hn-limit 8]
 *                                   [--raw-out <path>]
 *
 * --raw-out writes the collected raw items as JSON, which can be passed to
 * scripts/curate-with-copilot.mjs for AI curation.
 *
 * No third-party dependencies. Each source degrades gracefully: if one source
 * fails, the digest is still generated with a warning for that section.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  hn: clampInt(arg("--hn-limit", "8"), 1, 20, 8)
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

function stripTags(html) {
  return String(html ?? "").replace(/<[^>]*>/g, " ");
}

function clean(text) {
  return decodeEntities(stripTags(text)).replace(/\s+/g, " ").trim();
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
      starsToday
    });
    if (items.length >= limits.gh) break;
  }

  return items;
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

function buildDigest({ date, generatedAt, data, status }) {
  const { ph, gh, hn } = data;
  const lines = [];

  lines.push("---");
  lines.push(`date: ${date}`);
  lines.push(`generated_at: ${generatedAt}`);
  lines.push("sources: [producthunt, github-trending, hacker-news]");
  lines.push(
    `counts: { producthunt: ${ph.length}, github_trending: ${gh.length}, hacker_news: ${hn.length} }`
  );
  lines.push("---");
  lines.push("");
  lines.push(`# 每日趋势日报 · ${date}`);
  lines.push("");
  lines.push(
    `> 自动采集并整理自 Product Hunt、GitHub Trending 与 Hacker News · 生成时间 ${generatedAt.replace("T", " ").slice(0, 16)} UTC · [返回索引](README.md)`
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
    lines.push(
      `- **GitHub Trending**：${mdLink(top.repo, top.url)} 以今日 +${top.starsToday.toLocaleString("en-US")} stars 登顶${dist ? `；语言分布：${dist}` : ""}`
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
  lines.push(
    `- **数据源状态**：Product Hunt ${sourceLabel(status.ph)} · GitHub Trending ${sourceLabel(status.gh)} · Hacker News ${sourceLabel(status.hn)}`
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
    lines.push("| # | 仓库 | 语言 | 总 Stars | 今日新增 | 简介 |");
    lines.push("| ---: | --- | --- | ---: | ---: | --- |");
    gh.forEach((item, index) => {
      lines.push(
        `| ${index + 1} | ${mdLink(item.repo, item.url)} | ${esc(item.language)} | ${item.stars.toLocaleString("en-US")} | +${item.starsToday.toLocaleString("en-US")} | ${esc(item.description)} |`
      );
    });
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

  lines.push("---");
  lines.push("");
  lines.push(
    `_本文件由 GitHub Actions 自动生成于 ${generatedAt}，数据来源：[Product Hunt](https://www.producthunt.com/)、[GitHub Trending](https://github.com/trending)、[Hacker News](https://news.ycombinator.com/)。_`
  );
  lines.push("");

  return lines.join("\n");
}

/* ---------- index ---------- */

function rebuildIndex() {
  const files = fs
    .readdirSync(outDir)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.md$/.test(name))
    .sort()
    .reverse();

  const rows = files.map((name) => {
    const content = fs.readFileSync(path.join(outDir, name), "utf8");
    const date = name.replace(/\.md$/, "");
    const counts = content.match(
      /counts:\s*\{\s*producthunt:\s*(\d+),\s*github_trending:\s*(\d+),\s*hacker_news:\s*(\d+)\s*\}/
    );
    const [phCount, ghCount, hnCount] = counts ? counts.slice(1) : ["0", "0", "0"];
    return `| ${date} | ${phCount} | ${ghCount} | ${hnCount} | [查看](${name}) |`;
  });

  const md = [
    "# 每日趋势日报索引",
    "",
    "> 每天 08:00（北京时间）自动采集 Product Hunt、GitHub Trending 与 Hacker News，并整理成 Markdown 存档。",
    "",
    files.length
      ? ["| 日期 | Product Hunt | GitHub Trending | Hacker News | 文件 |", "| --- | ---: | ---: | ---: | --- |", ...rows].join("\n")
      : "_暂无日报，首次运行 workflow 后自动生成。_",
    ""
  ].join("\n");

  fs.writeFileSync(path.join(outDir, "README.md"), md, "utf8");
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
      return collectHackerNews();
    })
  );

  const data = { ph: [], gh: [], hn: [] };
  const status = { ph: false, gh: false, hn: false };
  const keys = ["ph", "gh", "hn"];

  results.forEach((result, index) => {
    const key = keys[index];
    const label = SOURCES[index].label;
    if (result.status === "fulfilled" && result.value.length) {
      data[key] = result.value;
      status[key] = true;
      console.log(`${label}: ${result.value.length} items`);
    } else {
      const reason = result.status === "rejected" ? result.reason.message : "no items parsed";
      console.warn(`${label}: FAILED (${reason})`);
    }
  });

  const markdown = buildDigest({ date: today, generatedAt, data, status });
  const outFile = path.join(outDir, `${today}.md`);
  fs.writeFileSync(outFile, markdown, "utf8");
  rebuildIndex();

  console.log(`written: ${path.relative(root, outFile)}`);
  console.log(`written: ${path.relative(root, path.join(outDir, "README.md"))}`);

  if (rawOut) {
    const rawPath = path.resolve(root, rawOut);
    fs.mkdirSync(path.dirname(rawPath), { recursive: true });
    const raw = { date: today, generatedAt, limits, status, data };
    fs.writeFileSync(rawPath, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
    console.log(`written: ${rawPath}`);
  }

  if (!status.ph && !status.gh && !status.hn) {
    console.error("All sources failed; digest contains warnings only.");
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(`collect-trends crashed: ${error.message}`);
  process.exit(1);
});
