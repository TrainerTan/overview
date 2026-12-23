#!/usr/bin/env node
/**
 * Check every external site URL configured in sites.js.
 *
 * Usage:
 *   node scripts/check-links.mjs [--summary <path>] [--report <path>] [--timeout <ms>]
 *
 * Exit code is 1 only when at least one link fails (network error or 4xx/5xx).
 * 403 / 405 / 429 are reported as warnings because bot protection often triggers them.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

function argValue(flag, fallback = "") {
  const index = args.indexOf(flag);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
}

const summaryPath = argValue("--summary");
const reportPath = argValue("--report");
const timeoutMs = Number(argValue("--timeout", "15000")) || 15000;

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "sites.js"), "utf8"), sandbox, {
  filename: "sites.js",
  timeout: 2000
});
const config = sandbox.window.SITE_HUB || {};
const sites = Array.isArray(config.sites) ? config.sites : [];

const targets = [...new Set(
  sites
    .filter((site) => site && site.status !== "soon" && /^https?:\/\//i.test(site.url || ""))
    .map((site) => site.url)
)];

const WARN_STATUSES = new Set([403, 405, 429]);
const USER_AGENT =
  "Mozilla/5.0 (compatible; overview-link-check/1.0; +https://trainertan.github.io/overview/)";

async function probe(url) {
  let status = 0;
  let error = "";

  for (const method of ["HEAD", "GET"]) {
    try {
      const response = await fetch(url, {
        method,
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": USER_AGENT, accept: "*/*" }
      });
      try {
        await response.body?.cancel();
      } catch {
        /* body already consumed or empty */
      }
      status = response.status;
      error = "";
      if (status >= 200 && status < 400) break;
    } catch (err) {
      status = 0;
      error = err && err.message ? err.message : String(err);
    }
  }

  let level = "fail";
  if (status >= 200 && status < 400) level = "ok";
  else if (WARN_STATUSES.has(status)) level = "warn";

  return { url, status, level, error };
}

async function run() {
  const results = [];
  const batchSize = 4;
  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = await Promise.all(targets.slice(i, i + batchSize).map(probe));
    results.push(...batch);
  }

  const ok = results.filter((r) => r.level === "ok").length;
  const warn = results.filter((r) => r.level === "warn").length;
  const fail = results.filter((r) => r.level === "fail").length;

  const icon = { ok: "OK  ", warn: "WARN", fail: "FAIL" };
  for (const r of results) {
    const detail = r.error ? r.error : `HTTP ${r.status}`;
    console.log(`${icon[r.level]}  ${r.url}  (${detail})`);
  }
  console.log(`\n${results.length} links checked: ${ok} ok, ${warn} warnings, ${fail} failed`);

  const summary = {
    generatedAt: new Date().toISOString(),
    ok: fail === 0,
    total: results.length,
    passed: ok,
    warnings: warn,
    failed: fail,
    results
  };

  if (reportPath) {
    const target = path.resolve(root, reportPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  }

  if (summaryPath) {
    const esc = (value) => String(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
    const rows = results.map(
      (r) =>
        `| ${r.level === "ok" ? "✅" : r.level === "warn" ? "⚠️" : "❌"} | [${esc(r.url)}](${r.url}) | ${esc(
          r.error ? r.error : `HTTP ${r.status}`
        )} |`
    );
    const md = [
      "## 外部链接巡检结果",
      "",
      `**汇总**：共 ${results.length} 个链接，✅ ${ok} 正常，⚠️ ${warn} 警告，❌ ${fail} 失败`,
      "",
      "| 状态 | 链接 | 结果 |",
      "| --- | --- | --- |",
      ...rows,
      ""
    ].join("\n");
    fs.appendFileSync(summaryPath, md, "utf8");
  }

  process.exit(fail === 0 ? 0 : 1);
}

run().catch((error) => {
  console.error(`link check crashed: ${error.message}`);
  process.exit(1);
});
