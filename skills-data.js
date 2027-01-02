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
      "jasper 的实用 AI Agent Skills 合集，遵循 Agent Skills 的 SKILL.md 规范，适用于 OpenCode、Claude Code 等支持 skills 的 Agent，支持 npx skills 一键安装。"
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
      id: "multimodal",
      label: "多模态生成",
      icon: "🎬",
      description:
        "调用多模态模型完成图像、视频与语音任务：批量生成设定图、按分镜生成视频片段，并预留语音合成与识别接口。"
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
    },
    {
      id: "teleai-multimodal",
      name: "teleai-multimodal",
      title: "TeleAI 多模态生成",
      category: "multimodal",
      icon: "🎬",
      version: "1.0.0",
      author: "marketing-ai",
      summary:
        "统一调用天翼 AI 开放平台（TeleAI MaaS）多模态能力的单入口技能：用 Xing-Image2.0 文生图或批量生成设定图，用 Xing-Video2.0 文生视频、首帧/首尾帧与按分镜批量分段，并预留 TTS / ASR 接口。",
      description:
        "一个入口收敛图像、视频与语音能力：image 与 video 子命令已实现且零 npm 依赖，tts / asr 已调研并预留；提交前强制复述计费项，支持任务回查与续跑，避免盲目重提造成重复计费。",
      dependencies: ["Node.js 22+"],
      highlights: [
        "image：Xing-Image2.0 文生图，支持单条 prompt 与按 *-cast.json / *-art.json 批量生成设定图",
        "video：Xing-Video2.0（Xing-Video2.1）文生视频、首帧/首尾帧图生视频，可按 novel-storyboard 批量分段并写入 manifest.json",
        "tts / asr：Xing-Audio4.0 语音能力已调研并预留，当前只打印接口摘要、不发请求",
        "计费确认与 --dry-run 干跑；轮询超时按 requestId / taskId 续查，下载不带 Authorization 并校验文件魔数"
      ],
      triggers: [
        "用 TeleAI 出一张橘猫设定图",
        "按分镜批量生成 TeleAI 视频",
        "回查 TeleAI 图片 / 视频任务",
        "规划 TeleAI TTS / ASR 接入"
      ],
      notFor: "不用于 TTS / ASR 实际合成（当前仅预留接口），也不替代其他平台的图像 / 视频生成技能。",
      outputs: ["PNG 设定图", "MP4 视频分段", "manifest.json", "prompts/"],
      tags: ["TeleAI", "文生图", "文生视频", "多模态", "TTS/ASR"],
      url: "https://github.com/TrainerTan/jasper-skills/tree/main/teleai-multimodal",
      skillFile: "https://github.com/TrainerTan/jasper-skills/blob/main/teleai-multimodal/SKILL.md"
    }
  ]
};
