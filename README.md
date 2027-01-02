# Overview · 站点总览

用于集中存放与跳转你的各类站点页面（项目、笔记、工具、实验等）的导航入口页。零依赖纯静态站点，可直接部署到 GitHub Pages。

## 特性

- 站点目录：搜索（快捷键 `/`）、分类筛选、卡片网格，支持「即将上线」状态
- 热点追踪页（`trends.html`）：从 `digests/` 自动汇总热点，按分类与关键词标签打标，以表格紧凑展示并支持搜索 / 分类 / 标签 / 日期筛选；按日期分组折叠，默认展开当天（最新一天），滚动保留最近 30 天
- 技能仓库页（`skills.html`）：展示 `TrainerTan/jasper-skills` 仓库中的 AI Agent Skills，按分类给出类别介绍，并展示单个技能的用途、依赖、触发示例与安装步骤（推荐 `npx skills` 一键安装）；首页顶部导航与卡片均提供入口并显示技能数量
- 重点关注页（`focus.html`）：集中跟踪 **AAS（aaskills.tech）**、**AgentsLLM** 与 **蝶动AI导航（diedong.com）** 的版本发布、仓库提交、文档更新、项目收录与热门技能动态；数据由 `scripts/collect-focus.mjs` 每日自动采集到 `focus-data.js`
- 数据与页面分离：所有站点集中配置在 `sites.js`，技能数据配置在 `skills-data.js`，新增站点 / 技能无需改动 HTML
- 极简浅色设计（Vercel / Stripe 风格），支持深色模式与系统主题跟随
- 响应式布局，桌面 / 平板 / 手机均适配，尊重 `prefers-reduced-motion`
- 语义化 HTML、无障碍跳转链接与键盘焦点样式

## 本地预览

在 `overview/` 目录下直接打开 `index.html`，或启动本地静态服务器：

```bash
cd overview
python -m http.server 8000
# 打开 http://localhost:8000
```

## 新增 / 修改站点

编辑 `overview/sites.js`：

```js
{
  title: "新站点",
  url: "https://example.com",   // 留空或 status: "soon" 表示即将上线
  description: "一句话描述",
  category: "project",          // 对应 categories 中的 id
  tags: ["Tag1", "Tag2"],       // 可选
  icon: "✦",                    // 可选，缺省取名称首字
  featured: true,               // 可选，桌面端占两列
  status: "online"              // 可选："online"（默认）或 "soon"
}
```

- 修改 `categories` 可增删分类
- 修改 `profile` 可更新站点标题、简介、邮箱与 GitHub 链接
- 强调色在 `styles.css` 顶部的 `--accent` 变量中调整

## 自动化（GitHub Actions）

站点自带一套零依赖的 CI / 巡检脚本与可复用的自定义 Action：

| 文件 | 作用 |
| --- | --- |
| `.github/actions/validate-site/action.yml` | **自定义 composite Action**：校验 `sites.js` 结构、HTML 锚点、本地资源、CSS 与 `llms.txt`，输出 JSON 报告 |
| `.github/actions/collect-trends/action.yml` | **自定义 composite Action**：抓取 **AgentsLLM（重点关注）**、Product Hunt、GitHub Trending、Hacker News、Hugging Face（热门模型 / 每日论文）与 TechCrunch AI，生成每日 Markdown 日报并导出原始 JSON |
| `.github/workflows/ci.yml` | push / PR 时运行校验，并把 `site-report.json` 作为 artifact 上传 |
| `.github/workflows/link-check.yml` | 每周一 09:00（北京时间）及 `sites.js` 变更时巡检外部链接，结果写入 Step Summary |
| `.github/workflows/daily-digest.yml` | 每天 08:00（北京时间）生成 `digests/YYYY-MM-DD.md`，同时运行 `collect-focus.mjs` 更新 `focus-data.js`，调用 Copilot 梳理后提交回仓库并触发 Pages 部署 |
| `.github/workflows/deploy-pages.yml` | 校验通过后构建并部署到 GitHub Pages（需将 Pages Source 设为 **GitHub Actions**） |
| `scripts/check-site.mjs` | 校验脚本，可在本地直接运行 |
| `scripts/check-links.mjs` | 外链巡检脚本，可在本地直接运行 |
| `scripts/collect-trends.mjs` | 趋势采集脚本，可手动生成任意日期的日报 |
| `scripts/build-trends-index.mjs` | 解析 `digests/*.md`，生成 `digests/trends-data.js` 热点数据与索引，并删除超出 30 天窗口的旧日报 |
| `scripts/curate-with-copilot.mjs` | 调用 GitHub Copilot CLI 为日报生成「Copilot 梳理」章节 |
| `scripts/collect-focus.mjs` | 采集重点关注站点（AAS 目录/版本/提交/文档、AgentsLLM 热门技能、蝶动AI导航 搜索知识/飙升榜/最新收录），生成 `focus-data.js` |

本地运行：

```bash
node scripts/check-site.mjs
node scripts/check-links.mjs
node scripts/collect-trends.mjs            # 生成今日日报到 digests/
node scripts/collect-trends.mjs --date 2026-12-24 --agentsllm-limit 12 --ph-limit 10 --gh-limit 25 --gh-board-limit 15 --hn-limit 8 --hf-limit 8 --paper-limit 6 --news-limit 8
node scripts/collect-trends.mjs --raw-out raw.json   # 同时导出原始 JSON
node scripts/collect-focus.mjs                     # 生成重点关注数据到 focus-data.js
node scripts/build-trends-index.mjs --today 2026-12-23 --days 30   # 单独重建热点数据与索引（含过期清理）
node scripts/curate-with-copilot.mjs --raw raw.json  # 本地已登录 copilot CLI 时可生成 AI 梳理
```

## 每日趋势日报

- 索引：`digests/README.md`，每日存档：`digests/YYYY-MM-DD.md`，热点数据：`digests/trends-data.js`
- 热点追踪页：`trends.html` 读取 `digests/trends-data.js`，为每条热点打上**分类**（产品 / 开源 / 社区 / 技能 / 模型 / 论文 / 新闻）与**关键词标签**（Agent / 大模型 / 编程 / 多模态 / 安全 / 推理训练 / 融资 / 工具 / 研究），以表格紧凑展示，可按分类、标签、日期与关键词筛选，并从日期标题进入当日日报原文；日期分组可折叠，默认只展开当天（最新一天），其他日期折叠；**重点关注信息源 AgentsLLM 的技能条目会高亮标示**
- 滚动保留：默认只保留最近 30 天日报；每次采集后 `build-trends-index.mjs` 会删除超出窗口的 `digests/YYYY-MM-DD.md`，热点页也只呈现窗口内的数据。索引与热点数据由采集脚本自动重建
- 数据源（以 AI 为主）：
  - **AgentsLLM（重点关注）**：`https://agentsllm.dev/` 首页 Trending Skills（热门）与 New This Week（本周新）技能卡片，记录分类、Stars、安全扫描状态与作者；日报中单列「AgentsLLM · 热门 Skills（重点关注）」章节并置于今日速览之后
  - Product Hunt Atom Feed（新产品）
  - GitHub Trending（daily；采集页面候选，默认上限 25 个、全量写入热点索引；日报同时输出三个榜单，每榜默认最多 15 个、数据允许时不少于 10 个）：**新增项目**（较上一份日报首次上榜，按今日新增 Stars 排序；无历史快照时只记「首次记录」）、**增长最快**（按页面 `stars today` 今日新增 Stars 降序）、**今日最火**（按 GitHub Trending 官方排名升序）
  - Hacker News 官方 API（热门讨论）
  - Hugging Face Models API（`trendingScore` 热门模型）
  - Hugging Face Daily Papers API（每日论文与 upvotes）
  - TechCrunch AI RSS（AI 行业新闻）
- 内容：Copilot 梳理（今日主线、精选推荐、编辑观察）、今日速览、AgentsLLM 热门 Skills（重点关注）、Product Hunt 热门产品、GitHub Trending 热门仓库（全量候选表 + 新增项目 / 增长最快 / 今日最火三个榜单 + 语言分布）、Hacker News 热门讨论、Hugging Face 热门模型、Hugging Face 每日论文、TechCrunch AI 新闻
- **Copilot 梳理**：workflow 安装 `@github/copilot` 并用内置 `GITHUB_TOKEN`（权限 `copilot-requests: write`）调用 Copilot CLI；模型不授予任何工具权限，只根据采集到的 JSON 生成 Markdown 章节，再插入确定性榜单之前。费用计入仓库所有者的 Copilot 席位
- 降级策略：Copilot CLI 未授权、调用失败或输出不符合格式时，自动保留模板日报并输出 warning，不会让 workflow 失败；单个数据源失败时在日报中标记 ⚠️，全部失败才让任务失败
- 每天生成后通过 `gh workflow run deploy-pages.yml` 触发 Pages 部署（`GITHUB_TOKEN` 推送的提交不会自动触发其他 workflow）

> 推送 `.github/workflows/` 下的文件需要 token 具备 **Workflows: Read and write** 权限（classic token 为 `workflow` scope）。

## 部署到 GitHub Pages

**方式一：GitHub Actions 部署（当前使用）**

1. 确认仓库已包含 `.github/workflows/deploy-pages.yml`
2. 在 **Settings → Pages → Build and deployment** 中将 **Source** 设为 **GitHub Actions**
3. 之后每次推送到 `main`（或 `daily-digest` workflow 触发）都会先校验再部署

**方式二：分支部署**

1. 将 `overview/` 内的文件推送到仓库的 `main` 分支
2. 在仓库 **Settings → Pages → Build and deployment** 中选择 **Deploy from a branch**，指向 `main` / root
3. 推送后自动构建，访问 `https://<username>.github.io/overview/`

## 文件结构

```
overview/
├── .github/
│   ├── actions/
│   │   ├── validate-site/action.yml       # 自定义校验 Action
│   │   └── collect-trends/action.yml      # 自定义趋势采集 Action
│   └── workflows/
│       ├── ci.yml                         # 持续校验
│       ├── link-check.yml                 # 外链巡检
│       ├── daily-digest.yml               # 每日趋势日报
│       └── deploy-pages.yml               # Pages 部署
├── scripts/
│   ├── check-site.mjs                     # 站点校验脚本
│   ├── check-links.mjs                    # 外链巡检脚本
│   ├── collect-trends.mjs                 # 趋势采集脚本
│   ├── collect-focus.mjs                  # 重点关注站点采集脚本
│   ├── build-trends-index.mjs             # 热点打标 / 索引 / 过期清理脚本
│   └── curate-with-copilot.mjs            # Copilot 梳理脚本
├── digests/
│   ├── README.md                          # 日报索引
│   ├── trends-data.js                     # 热点追踪数据（自动生成）
│   └── YYYY-MM-DD.md                      # 每日趋势日报（仅保留最近 30 天）
├── index.html          # 首页页面结构
├── trends.html         # 热点追踪页
├── skills.html         # 技能仓库介绍页
├── focus.html          # 重点关注站点动态页
├── styles.css          # 设计变量与所有样式
├── app.js              # 首页主题切换、目录渲染、搜索与筛选
├── trends.js           # 热点追踪页筛选与渲染
├── skills-data.js      # 技能仓库分类与技能数据（新增技能编辑这里）
├── skills.js           # 技能仓库页筛选、分类介绍与技能卡片渲染
├── focus-data.js       # 重点关注站点动态数据（自动生成）
├── focus.js            # 重点关注页渲染与主题切换
├── sites.js            # 站点与分类配置（日常编辑这里）
├── llms.txt            # 面向 LLM 的站点说明与入口索引
├── assets/favicon.svg  # 站点图标
└── README.md
```
