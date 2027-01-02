#!/usr/bin/env node
/**
 * Use GitHub Copilot CLI to curate the daily trends digest.
 *
 * Usage:
 *   node scripts/curate-with-copilot.mjs --raw <raw.json> [--digest <digest.md>]
 *                                         [--model <model>] [--timeout <ms>]
 *   node scripts/curate-with-copilot.mjs --raw <raw.json> --digest <digest.md>
 *                                         --section-file <prewritten.md>
 *
 * The script feeds the collected raw items to `copilot` through a piped
 * prompt and splices the generated "## Copilot 梳理" section into the digest,
 * right before "## 今日速览". The deterministic tables further down are never
 * rewritten by the model.
 *
 * Curation is best effort:
 *   - if Copilot CLI is missing, fails, times out, or returns something that
 *     does not look like the expected section, the digest is left untouched
 *     and the step still exits 0 (a warning annotation is printed);
 *   - missing/invalid inputs (raw JSON, digest file, options) still exit 1.
 *
 * Authentication: set GITHUB_TOKEN (with `copilot-requests: write` in the
 * workflow), COPILOT_GITHUB_TOKEN or GH_TOKEN. No tools are granted to the
 * model, so prompt-injected instructions in scraped pages cannot run commands.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

function arg(flag, fallback = "") {
  const index = args.indexOf(flag);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
}

const AI_HEADING = "## Copilot 梳理";
const SUMMARY_HEADING = "## 今日速览";
const AI_NOTE = "> 由 GitHub Copilot 基于当日采集数据自动梳理，仅供参考。";

function warn(message) {
  console.warn(`::warning title=Copilot curation skipped::${message}`);
}

function writeSummary(statusLine) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  try {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Copilot 梳理\n\n${statusLine}\n`,
      "utf8"
    );
  } catch {
    /* summary is optional */
  }
}

function truncate(text, max) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function buildPayload(raw) {
  const data = raw.data || {};
  const pick = (items, mapper, limit) => (Array.isArray(items) ? items.slice(0, limit).map(mapper) : []);
  return {
    date: raw.date,
    generatedAt: raw.generatedAt,
    status: raw.status,
    githubStrategy: raw.githubStrategy || undefined,
    agentsllm_focus: pick(data.agentsllm, (item) => ({
      name: item.name,
      owner: item.owner,
      description: truncate(item.description, 140),
      category: item.category,
      section: item.sectionLabel || item.section,
      stars: item.stars,
      language: item.language,
      security: item.security && item.security.label,
      url: item.url
    }), 15),
    producthunt: pick(data.ph, (item) => ({
      title: item.title,
      tagline: truncate(item.tagline, 120),
      url: item.url,
      author: item.author || undefined
    }), 12),
    github_trending: pick(data.gh, (item) => ({
      repo: item.repo,
      description: truncate(item.description, 140),
      language: item.language,
      stars: item.stars,
      starsToday: item.starsToday,
      isNew: Boolean(item.isNew),
      status: item.status || (item.isNew ? "新增" : "在榜"),
      trendingRank: item.trendingRank,
      growthRank: item.growthRank,
      url: item.url
    }), 30),
    hacker_news: pick(data.hn, (item) => ({
      title: item.title,
      score: item.score,
      comments: item.comments,
      domain: item.domain,
      url: item.url,
      hnUrl: item.hnUrl
    }), 12),
    huggingface_models: pick(data.hf, (item) => ({
      id: item.id,
      task: item.task,
      likes: item.likes,
      downloads: item.downloads,
      url: item.url
    }), 10),
    huggingface_papers: pick(data.papers, (item) => ({
      id: item.id,
      title: truncate(item.title, 140),
      upvotes: item.upvotes,
      date: item.date || undefined,
      summary: truncate(item.summary, 160),
      url: item.url
    }), 10),
    techcrunch_ai: pick(data.news, (item) => ({
      title: truncate(item.title, 140),
      url: item.url,
      author: item.author || undefined,
      publishedAt: item.publishedAt || undefined
    }), 10)
  };
}

function buildPrompt(raw) {
  const payload = buildPayload(raw);
  return [
    `你是一名科技趋势编辑。下面是 ${raw.date} 从 AgentsLLM（重点关注信息源）、Product Hunt、GitHub Trending、Hacker News、Hugging Face（热门模型与每日论文）和 TechCrunch AI 自动采集的原始数据（JSON）。`,
    "请基于这些数据做「梳理和整理」，只输出简体中文 Markdown 正文，不要用代码块包裹，不要写开场白或结束语。",
    "",
    "严格按以下结构输出：",
    "",
    `${AI_HEADING}`,
    "",
    "### 今日主线",
    "3-4 条要点：归纳当天最值得关注的主题或趋势，尽量跨数据源建立联系，并标注来源（如 AgentsLLM / Product Hunt / GitHub Trending / Hacker News / Hugging Face / TechCrunch AI）。优先关注 AI 模型、Agent、开源项目与产品发布；AgentsLLM（data.agentsllm_focus）是重点关注信息源，请至少用 1 条要点或 1-2 个精选推荐覆盖其中的热门 / 本周新 Skills，并说明安全扫描状态（security）。",
    "",
    "### 精选推荐",
    "挑出 4-6 个最值得点开的具体条目，每条一行，格式：`- **名称**（来源）— 推荐理由`，名称使用 Markdown 链接指向数据中的 URL。",
    "",
    "### 编辑观察",
    "2-3 条简短观察、提醒或后续值得关注的建议。",
    "",
    "要求：",
    "- 只能使用给定数据，禁止编造数据中不存在的产品、仓库、数字或事实；引用数字时须与数据一致。",
    "- 如果某个来源的 status 为 false（抓取失败），请在开头明确说明该来源缺失。",
    "- AgentsLLM 数据来自 https://agentsllm.dev/ 首页 Trending Skills 与 New This Week，字段 section 表示热门 / 本周新，security 为站点安全扫描状态（通过 / 未通过 / 审计异常 / 待扫描），引用时须与数据一致。",
    "- GitHub Trending 本次采集页面全部候选（data.gh，最多 30 个），并在日报下方拆成三个榜单：新增项目（isNew=true，较上一份日报首次上榜）、增长最快（growthRank 越小增长越快，按 starsToday 降序）、今日最火（trendingRank 越小越靠前，按官方排名）。每个榜单默认展示 15 个，数据不足时展示实际数量；status=首次记录 表示暂无历史快照，不代表新增。可在推荐理由中体现「新增」或增长表现，禁止把首次记录说成新增。",
    "- 语言简洁、有信息密度，总字数控制在 500-800 字。",
    "- 不要重复列出完整榜单表格（正文下方已有完整榜单）。",
    "- 不要调用任何工具，直接根据下面的数据作答。",
    "",
    "原始数据（JSON）：",
    "```json",
    JSON.stringify(payload, null, 2),
    "```"
  ].join("\n");
}

function extractSection(text) {
  let section = String(text || "").trim();
  if (!section) return "";

  // Unwrap a fenced block if the model wrapped the whole answer in one.
  const fenced = section.match(/^```(?:markdown|md)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  if (fenced) section = fenced[1].trim();

  // Drop leading H1/H2 title the model may have added; we own the heading.
  section = section.replace(/^#{1,2}\s+[^\n]*\r?\n+/, "").trim();
  if (!section.startsWith(AI_HEADING)) {
    section = `${AI_HEADING}\n\n${section}`;
  }
  return `${section.trim()}\n`;
}

function validateSection(section) {
  const body = section.replace(AI_HEADING, "").trim();
  if (body.length < 100) return `section is too short (${body.length} chars)`;
  if (body.length > 8000) return `section is too long (${body.length} chars)`;
  const bullets = (body.match(/^\s*(?:[-*+]|\d+\.)\s+/gm) || []).length;
  if (bullets < 3) return `expected at least 3 bullet points, got ${bullets}`;
  const headings = (body.match(/^###\s+/gm) || []).length;
  if (headings < 2) return `expected at least 2 subheadings, got ${headings}`;
  return "";
}

function renderBlock(section) {
  const body = section.slice(section.indexOf(AI_HEADING) + AI_HEADING.length).trim();
  return [AI_HEADING, "", AI_NOTE, "", body, ""].join("\n");
}

function applySection(digest, section) {
  const block = renderBlock(section);
  let result = digest.replace(/\r\n/g, "\n");

  // Remove a previously generated Copilot section, if any.
  const start = result.indexOf(`${AI_HEADING}\n`);
  if (start !== -1) {
    const rest = result.slice(start + AI_HEADING.length);
    const next = rest.search(/\n##\s+(?!Copilot\s*梳理)/);
    if (next !== -1) {
      result = result.slice(0, start) + rest.slice(next + 1);
    } else {
      result = result.slice(0, start).replace(/\n+$/, "\n");
    }
  }

  const markerIndex = result.indexOf(`\n${SUMMARY_HEADING}`);
  if (markerIndex !== -1) {
    return `${result.slice(0, markerIndex + 1)}${block}\n${result.slice(markerIndex + 1)}`;
  }

  // Fallback: place after the first blockquote line of the digest.
  const quoteEnd = result.indexOf("\n\n", result.indexOf("\n> ") + 1);
  if (quoteEnd !== -1) {
    return `${result.slice(0, quoteEnd + 2)}${block}\n${result.slice(quoteEnd + 2)}`;
  }
  return `${result.replace(/\n+$/, "\n")}\n${block}`;
}

function runCopilot(prompt) {
  const bin = process.env.COPILOT_BIN || "copilot";
  const model = arg("--model", process.env.COPILOT_MODEL || "");
  const timeout = Number.parseInt(arg("--timeout", "240000"), 10) || 240000;
  const cliArgs = ["-s", "--no-ask-user", "--no-auto-update"];
  if (model) cliArgs.push("--model", model);

  const result = spawnSync(bin, cliArgs, {
    cwd: root,
    input: prompt,
    encoding: "utf8",
    env: { ...process.env, COPILOT_AUTO_UPDATE: "false" },
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true
  });

  if (result.error) {
    return { ok: false, error: result.error.code === "ENOENT" ? "copilot CLI not found" : result.error.message };
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").toString().trim().replace(/\s+/g, " ").slice(0, 400);
    return { ok: false, error: `copilot exited with ${result.status}${detail ? `: ${detail}` : ""}` };
  }
  const output = String(result.stdout || "").trim();
  if (!output) return { ok: false, error: "copilot returned empty output" };
  return { ok: true, output };
}

function main() {
  const rawArg = arg("--raw", "");
  if (!rawArg) {
    console.error("error: --raw <path> is required");
    process.exit(2);
  }
  const rawPath = path.resolve(root, rawArg);
  if (!fs.existsSync(rawPath)) {
    console.error(`error: raw data file not found: ${rawPath}`);
    process.exit(2);
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(rawPath, "utf8"));
  } catch (error) {
    console.error(`error: failed to parse raw data: ${error.message}`);
    process.exit(2);
  }

  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw.date || "") ? raw.date : new Date().toISOString().slice(0, 10);
  const digestPath = path.resolve(root, arg("--digest", `digests/${date}.md`));
  if (!fs.existsSync(digestPath)) {
    console.error(`error: digest file not found: ${digestPath}`);
    process.exit(2);
  }

  let generated = "";
  const sectionFile = arg("--section-file", "");
  if (sectionFile) {
    generated = fs.readFileSync(path.resolve(root, sectionFile), "utf8");
  } else {
    const prompt = buildPrompt({ ...raw, date });
    console.log(`Asking Copilot to curate ${date} digest (${prompt.length} chars prompt)...`);
    const result = runCopilot(prompt);
    if (!result.ok) {
      warn(`${result.error}; keeping the template digest without an AI section.`);
      writeSummary(`- 状态：⚠️ 已跳过（${result.error}）`);
      return;
    }
    generated = result.output;
  }

  const section = extractSection(generated);
  const problem = validateSection(section);
  if (problem) {
    warn(`unexpected Copilot output (${problem}); keeping the template digest without an AI section.`);
    writeSummary(`- 状态：⚠️ 已跳过（输出校验失败：${problem}）`);
    return;
  }

  const digest = fs.readFileSync(digestPath, "utf8");
  const updated = applySection(digest, section);
  fs.writeFileSync(digestPath, updated, "utf8");
  console.log(`Copilot curation applied: ${path.relative(root, digestPath)} (${section.length} chars)`);
  writeSummary(`- 状态：✅ 已生成并写入 \`${path.relative(root, digestPath)}\``);
}

main();
