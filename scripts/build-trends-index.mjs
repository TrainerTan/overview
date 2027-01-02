#!/usr/bin/env node
/**
 * Build the hotspot data file and digest index from digests/*.md.
 *
 * What it does:
 *   1. Deletes digest Markdown pages older than the rolling retention window
 *      (default: 30 days, inclusive of today).
 *   2. Parses every remaining digest into normalized hotspot items, assigning
 *      a primary category (by source) and keyword tags (Agent / 大模型 / 编程 ...).
 *   3. Writes digests/trends-data.js (window.TRENDS_DATA) for the static
 *      hotspot tracking page, and regenerates digests/README.md.
 *
 * Usage:
 *   node scripts/build-trends-index.mjs [--digests-dir digests] [--today YYYY-MM-DD]
 *                                       [--days 30]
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

export const CATEGORIES = [
  { id: "product", label: "产品" },
  { id: "open-source", label: "开源" },
  { id: "community", label: "社区" },
  { id: "skill", label: "技能" },
  { id: "model", label: "模型" },
  { id: "paper", label: "论文" },
  { id: "news", label: "新闻" }
];

export const KEYWORD_TAGS = [
  {
    id: "agent",
    label: "Agent",
    keywords: [
      "agent", "agents", "agentic", "computer-use", "computer use", "mcp", "copilot",
      "autonomous", "workflow automation", "智能体", "代理", "自主"
    ]
  },
  {
    id: "llm",
    label: "大模型",
    keywords: [
      "llm", "llms", "gpt", "claude", "gemini", "deepseek", "qwen", "llama", "mistral",
      "kimi", "language model", "language models", "foundation model", "reasoning model",
      "大模型", "语言模型", "推理模型", "开放权重", "open-weight", "open weights"
    ]
  },
  {
    id: "coding",
    label: "编程",
    keywords: [
      "coding", "code", "codex", "developer", "developers", "devin", "cursor", "ide",
      "programming", "pull request", "pull requests", "software engineering",
      "编程", "代码", "开发", "软件工程"
    ]
  },
  {
    id: "multimodal",
    label: "多模态",
    keywords: [
      "image", "images", "vision", "video", "videos", "audio", "speech", "voice",
      "multimodal", "3d", "diffusion", "image-text", "image-text-to-text",
      "text-to-image", "text-to-video", "图像", "视频", "语音", "多模态", "视觉"
    ]
  },
  {
    id: "safety",
    label: "安全",
    keywords: [
      "safety", "security", "jailbreak", "vulnerability", "vulnerabilities", "risk",
      "risks", "privacy", "alignment", "guardrail", "guardrails", "penetration",
      "安全", "风险", "隐私", "对齐", "护栏", "漏洞"
    ]
  },
  {
    id: "infra",
    label: "推理训练",
    keywords: [
      "inference", "gpu", "gpus", "kernel", "kernels", "cuda", "serving", "training",
      "benchmark", "benchmarks", "quantization", "推理", "训练", "算力",
      "显卡", "加速", "部署"
    ]
  },
  {
    id: "funding",
    label: "融资",
    keywords: [
      "funding", "raises", "raised", "raise", "valuation", "series a", "series b",
      "series c", "ipo", "acquisition", "acquires", "acquired", "融资", "收购",
      "估值", "亿美元"
    ]
  },
  {
    id: "tool",
    label: "工具",
    keywords: [
      "cli", "sdk", "api", "workflow", "workflows", "automation", "tool", "tools",
      "plugin", "plugins", "workbench", "library", "工具", "工作流", "自动化", "插件"
    ]
  },
  {
    id: "research",
    label: "研究",
    keywords: [
      "paper", "papers", "benchmark", "benchmarks", "dataset", "datasets",
      "evaluation", "research", "论文", "数据集", "评测", "基准", "研究"
    ]
  }
];

const SECTION_PARSERS = [
  { prefix: "AgentsLLM", category: "skill", source: "agentsllm", sourceLabel: "AgentsLLM", parse: parseAgentsLlmRow },
  { prefix: "Product Hunt", category: "product", source: "producthunt", sourceLabel: "Product Hunt", parse: parseProductHuntRow },
  { prefix: "GitHub Trending", category: "open-source", source: "github", sourceLabel: "GitHub Trending", parse: parseGithubRow },
  { prefix: "Hacker News", category: "community", source: "hackernews", sourceLabel: "Hacker News", parse: parseHackerNewsRow },
  { prefix: "Hugging Face · 热门模型", category: "model", source: "huggingface-models", sourceLabel: "Hugging Face 模型", parse: parseHfModelRow },
  { prefix: "Hugging Face · 每日论文", category: "paper", source: "huggingface-papers", sourceLabel: "Hugging Face 论文", parse: parseHfPaperRow },
  { prefix: "AI 新闻", category: "news", source: "techcrunch", sourceLabel: "TechCrunch AI", parse: parseNewsRow }
];

const COUNT_KEYS = [
  ["agentsllm", "skill"],
  ["producthunt", "product"],
  ["github_trending", "open-source"],
  ["hacker_news", "community"],
  ["hf_models", "model"],
  ["hf_papers", "paper"],
  ["ai_news", "news"]
];

/* ---------- markdown helpers ---------- */

function decodeCellEntities(text) {
  return String(text ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function cleanCell(cell) {
  return decodeCellEntities(String(cell ?? "").replace(/\*\*/g, "").replace(/`/g, "")).replace(/\s+/g, " ").trim();
}

function parseRow(line) {
  const cells = [];
  let current = "";
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\" && line[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (ch === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  if (cells.length && cells[0] === "") cells.shift();
  if (cells.length && cells[cells.length - 1] === "") cells.pop();
  return cells;
}

function extractLink(cell) {
  const match = String(cell ?? "").match(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/);
  if (match) return { text: cleanCell(match[1]), url: match[2] };
  const urlMatch = String(cell ?? "").match(/https?:\/\/[^\s)]+/);
  return { text: cleanCell(cell), url: urlMatch ? urlMatch[0] : "" };
}

/* ---------- section row parsers ---------- */

function parseAgentsLlmRow(cells) {
  const link = extractLink(cells[1] || "");
  const category = cleanCell(cells[2]);
  const stars = cleanCell(cells[4]);
  const security = cleanCell(cells[5]);
  const owner = cleanCell(cells[6]);
  const metaParts = [];
  if (category) metaParts.push(category);
  if (security) metaParts.push(`安全${security}`);
  if (stars) metaParts.push(`${stars} stars`);
  if (owner) metaParts.push(`by ${owner}`);
  return {
    title: link.text,
    url: link.url,
    summary: cleanCell(cells[3]),
    meta: metaParts.join(" · ")
  };
}

function parseProductHuntRow(cells) {
  const link = extractLink(cells[3] || "");
  const tail = String(cells[3] || "")
    .replace(/\[[^\]]+\]\([^)]+\)/, "")
    .replace(/^[\s·]+/, "")
    .trim();
  return {
    title: cleanCell(cells[1]),
    url: link.url,
    summary: cleanCell(cells[2]),
    meta: tail ? (tail.toLowerCase().startsWith("by ") ? tail : `by ${tail}`) : ""
  };
}

function parseGithubRow(cells) {
  const link = extractLink(cells[1] || "");
  // New format adds a 状态 column after 仓库; older digests keep the 6-column layout.
  const hasStatus = cells.length >= 7;
  const status = hasStatus ? cleanCell(cells[2]) : "";
  const language = cleanCell(cells[hasStatus ? 3 : 2]);
  const total = cleanCell(cells[hasStatus ? 4 : 3]);
  const todayStars = cleanCell(cells[hasStatus ? 5 : 4]).replace(/^\+/, "");
  const summary = cleanCell(cells[hasStatus ? 6 : 5]);
  const metaParts = [];
  if (status === "新增") metaParts.push("新增上榜");
  else if (status === "在榜") metaParts.push("在榜");
  else if (status) metaParts.push(status);
  if (language) metaParts.push(language);
  if (todayStars) metaParts.push(`今日 +${todayStars} stars`);
  if (total) metaParts.push(`总计 ${total} stars`);
  return {
    title: link.text,
    url: link.url,
    summary,
    meta: metaParts.join(" · ")
  };
}

function parseHackerNewsRow(cells) {
  const link = extractLink(cells[1] || "");
  const score = cleanCell(cells[2]);
  const commentsMatch = cleanCell(cells[3]).match(/(\d+)/);
  const domain = cleanCell(cells[4]);
  const metaParts = [];
  if (score) metaParts.push(`${score} points`);
  if (commentsMatch) metaParts.push(`${commentsMatch[1]} comments`);
  if (domain) metaParts.push(domain);
  return {
    title: link.text,
    url: link.url,
    summary: "",
    meta: metaParts.join(" · ")
  };
}

function parseHfModelRow(cells) {
  const link = extractLink(cells[1] || "");
  const task = cleanCell(cells[2]);
  const likes = cleanCell(cells[3]);
  const downloads = cleanCell(cells[4]);
  const metaParts = [];
  if (task && task !== "—") metaParts.push(task);
  if (likes) metaParts.push(`${likes} likes`);
  if (downloads) metaParts.push(`${downloads} downloads`);
  return { title: link.text, url: link.url, summary: "", meta: metaParts.join(" · ") };
}

function parseHfPaperRow(cells) {
  const link = extractLink(cells[1] || "");
  const upvotes = cleanCell(cells[2]);
  const date = cleanCell(cells[3]);
  const metaParts = [];
  if (upvotes) metaParts.push(`${upvotes} upvotes`);
  if (date && date !== "—") metaParts.push(date);
  return {
    title: link.text,
    url: link.url,
    summary: cleanCell(cells[4]),
    meta: metaParts.join(" · ")
  };
}

function parseNewsRow(cells) {
  const link = extractLink(cells[1] || "");
  const author = cleanCell(cells[3]);
  return {
    title: link.text,
    url: link.url,
    summary: cleanCell(cells[2]),
    meta: author ? `by ${author}` : ""
  };
}

/* ---------- tagging ---------- */

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesKeyword(haystack, keyword) {
  const kw = String(keyword || "").toLowerCase();
  if (!kw) return false;
  if (/^[a-z0-9 .-]+$/.test(kw)) {
    const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(kw)}(?=$|[^a-z0-9])`);
    return pattern.test(haystack);
  }
  return haystack.includes(kw);
}

function matchKeywordTags(text) {
  const haystack = String(text || "").toLowerCase();
  const matched = [];
  for (const tag of KEYWORD_TAGS) {
    if (tag.keywords.some((keyword) => matchesKeyword(haystack, keyword))) matched.push(tag.id);
  }
  return matched;
}

/* ---------- digest parsing ---------- */

export function parseDigestItems(date, markdown) {
  const items = [];
  let current = null;
  let rowIndex = 0;

  for (const rawLine of String(markdown ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("## ")) {
      const heading = line.slice(3).trim();
      current = SECTION_PARSERS.find((section) => heading.startsWith(section.prefix)) || null;
      rowIndex = 0;
      continue;
    }
    if (!current || !line.startsWith("|")) continue;
    const cells = parseRow(line);
    if (!cells.length || !/^\d+$/.test(cells[0])) continue;

    const parsed = current.parse(cells);
    if (!parsed || !parsed.title || !/^https?:\/\//i.test(parsed.url || "")) continue;
    rowIndex += 1;

    const haystack = [parsed.title, parsed.summary, parsed.meta].join(" ");
    items.push({
      id: `${date}-${current.source}-${rowIndex}`,
      date,
      source: current.source,
      sourceLabel: current.sourceLabel,
      category: current.category,
      tags: matchKeywordTags(haystack),
      title: parsed.title,
      url: parsed.url,
      summary: parsed.summary || "",
      meta: parsed.meta || ""
    });
  }

  return items;
}

function extractCounts(markdown, items) {
  const counts = {};
  for (const [key, categoryId] of COUNT_KEYS) {
    const match = markdown.match(new RegExp(`${key}:\\s*(\\d+)`));
    counts[key] = match ? Number(match[1]) : items.filter((item) => item.category === categoryId).length;
  }
  return counts;
}

/* ---------- dates ---------- */

export function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

export function cutoffDate(today, retentionDays) {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (retentionDays - 1));
  return isoDate(date);
}

/* ---------- outputs ---------- */

function renderIndexReadme(payload) {
  const rows = payload.days.map((day) => {
    const c = day.counts;
    return `| ${day.date} | ${c.agentsllm ?? 0} | ${c.producthunt ?? 0} | ${c.github_trending ?? 0} | ${c.hacker_news ?? 0} | ${c.hf_models ?? 0} | ${c.hf_papers ?? 0} | ${c.ai_news ?? 0} | [查看](${day.date}.md) |`;
  });

  return [
    "# 每日趋势日报索引",
    "",
    `> 每天 08:00（北京时间）自动采集 **AgentsLLM（重点关注）**、Product Hunt、GitHub Trending、Hacker News、Hugging Face 与 TechCrunch AI，并整理成 Markdown 存档。仅保留最近 ${payload.retentionDays} 天（${payload.window.start} 至 ${payload.window.end}），更早的日报自动清理。`,
    "",
    "> 交互式浏览：[热点追踪页](../trends.html)；原始数据：[trends-data.js](trends-data.js)",
    "",
    rows.length
      ? [
          "| 日期 | AgentsLLM | Product Hunt | GitHub Trending | Hacker News | HF 模型 | HF 论文 | AI 新闻 | 文件 |",
          "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
          ...rows
        ].join("\n")
      : "_暂无日报，首次运行 workflow 后自动生成。_",
    ""
  ].join("\n");
}

export function buildTrendsIndex({ digestsDir = "digests", today = "", retentionDays = 30 } = {}) {
  const dir = path.resolve(root, digestsDir);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(today || "") ? today : isoDate(new Date());
  const daysCount = clampInt(String(retentionDays), 1, 366, 30);
  const cutoff = cutoffDate(day, daysCount);

  fs.mkdirSync(dir, { recursive: true });
  const allFiles = fs
    .readdirSync(dir)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.md$/.test(name))
    .sort();

  const removed = [];
  const kept = [];
  for (const name of allFiles) {
    const date = name.slice(0, 10);
    if (date < cutoff) {
      fs.unlinkSync(path.join(dir, name));
      removed.push(name);
    } else if (date <= day) {
      kept.push(name);
    }
  }
  kept.sort().reverse();

  const days = [];
  const items = [];
  for (const name of kept) {
    const date = name.slice(0, 10);
    const markdown = fs.readFileSync(path.join(dir, name), "utf8");
    const dayItems = parseDigestItems(date, markdown);
    days.push({
      date,
      digest: `digests/${name}`,
      itemCount: dayItems.length,
      counts: extractCounts(markdown, dayItems)
    });
    items.push(...dayItems);
  }

  const categoryCounts = new Map(CATEGORIES.map((category) => [category.id, 0]));
  const tagCounts = new Map(KEYWORD_TAGS.map((tag) => [tag.id, 0]));
  for (const item of items) {
    categoryCounts.set(item.category, (categoryCounts.get(item.category) || 0) + 1);
    for (const tagId of item.tags) tagCounts.set(tagId, (tagCounts.get(tagId) || 0) + 1);
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    retentionDays: daysCount,
    window: { start: cutoff, end: day },
    categories: CATEGORIES.map((category) => ({
      id: category.id,
      label: category.label,
      count: categoryCounts.get(category.id) || 0
    })),
    tags: KEYWORD_TAGS.map((tag) => ({
      id: tag.id,
      label: tag.label,
      count: tagCounts.get(tag.id) || 0
    })).filter((tag) => tag.count > 0),
    days,
    items
  };

  const dataFile = path.join(dir, "trends-data.js");
  fs.writeFileSync(
    dataFile,
    `/* Auto-generated by scripts/build-trends-index.mjs from digests/*.md. Do not edit by hand. */\nwindow.TRENDS_DATA = ${JSON.stringify(payload, null, 2)};\n`,
    "utf8"
  );
  fs.writeFileSync(path.join(dir, "README.md"), renderIndexReadme(payload), "utf8");

  return { payload, kept, removed, dataFile, readmeFile: path.join(dir, "README.md") };
}

function main() {
  const digestsDir = arg("--digests-dir", "digests");
  const todayArg = arg("--today", "");
  const today = /^\d{4}-\d{2}-\d{2}$/.test(todayArg) ? todayArg : isoDate(new Date());
  const retentionDays = clampInt(arg("--days", "30"), 1, 366, 30);
  const result = buildTrendsIndex({ digestsDir, today, retentionDays });
  console.log(
    `hotspot data: ${result.kept.length} digests, ${result.payload.items.length} items, ${result.removed.length} expired removed`
  );
  if (result.removed.length) console.log(`removed: ${result.removed.join(", ")}`);
  console.log(`written: ${path.relative(root, result.dataFile)}`);
  console.log(`written: ${path.relative(root, result.readmeFile)}`);
}

if (path.resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`build-trends-index crashed: ${error.message}`);
    process.exit(1);
  }
}
