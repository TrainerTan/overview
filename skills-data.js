/* =========================================================
   技能仓库配置 — 新增 / 修改技能只需要编辑这个文件
   =========================================================
   字段说明：
   - repo:        仓库信息（名称、地址、规范链接）
   - categories:  技能分类，含名称、图标与类别介绍
   - skills:      技能列表，category 对应 categories 的 id
   ========================================================= */
window.SKILLS_HUB = {
  repo: {
    name: "jasper-skills",
    url: "https://github.com/TrainerTan/jasper-skills",
    readme: "https://github.com/TrainerTan/jasper-skills#readme",
    spec: "Agent Skills",
    specUrl: "https://agentskills.io",
    intro:
      "jasper 的实用 AI Agent Skills 合集，遵循 Agent Skills 的 SKILL.md 规范，适用于 OpenCode、Claude Code 等支持 skills 的 Agent。"
  },

  categories: [
    {
      id: "git-history",
      label: "Git 与版本历史",
      icon: "🧭",
      description:
        "围绕 Git 仓库历史的只读分析技能：按日期或提交范围复盘改动，讲清楚每个提交改了什么、为什么改、带来哪些影响。"
    },
    {
      id: "writing-docs",
      label: "文档与写作",
      icon: "✍️",
      description:
        "把零散信息整理成结构清晰的文档、报告与说明，适合技术写作、会议纪要和知识沉淀。"
    },
    {
      id: "automation",
      label: "效率与自动化",
      icon: "⚙️",
      description:
        "把重复的日常操作封装成可复用的 Agent 工作流，减少手工步骤，让流程更稳定。"
    }
  ],

  skills: [
    {
      id: "commit-date-review",
      name: "commit-date-review",
      title: "Commit 日期解读",
      category: "git-history",
      icon: "📅",
      version: "1.1.0",
      author: "dsh-media-desk",
      summary:
        "按指定日期或日期范围复盘 Git commit：逐条说明改了什么、为什么改、带来什么影响，输出中文 Markdown 报告与可交互的离线 Web 预览。",
      description:
        "只读地读取 Git 历史，按 committer 时间筛选单日或闭区间内的提交，逐条分析改动内容、动机与影响，生成 report.md 和单文件离线 preview.html。",
      dependencies: ["git", "bun"],
      optionalDependencies: ["Node.js"],
      highlights: [
        "支持单日或起止日期闭区间复盘，默认取最新 commit 当天（00:00:00–23:59:59）",
        "每条 commit 输出改了什么 / 为什么改 / 影响（变化、好的、坏的）与风险标注",
        "生成中文 Markdown 报告与可交互的离线 Web 预览，可本机回环地址预览",
        "全程只读：不 checkout、reset、stash、commit 或改动工作区"
      ],
      triggers: ["解读今天的 commit", "看看 2026-12-26 改了什么", "生成某段时间的 commit 解读报告"],
      notFor: "不用于代码审查、生成 PR 描述或修改代码。",
      outputs: ["report.md", "preview.html", "collected.json"],
      tags: ["Git", "Commit", "报告", "离线预览"],
      url: "https://github.com/TrainerTan/jasper-skills/tree/main/commit-date-review",
      skillFile: "https://github.com/TrainerTan/jasper-skills/blob/main/commit-date-review/SKILL.md"
    }
  ]
};
