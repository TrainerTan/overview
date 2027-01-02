/* =========================================================
   站点总览配置 — 新增 / 修改站点只需要编辑这个文件
   =========================================================
   字段说明：
   - title:       站点名称
   - url:         站点地址（https://...）；即将上线可留空
   - description: 一句话描述
   - category:    对应下方 categories 的 id
   - tags:        标签数组（可选）
   - icon:        简短字符 / emoji（可选，缺省取名称首字）
   - featured:    true 时在桌面端占两列（可选）
   - status:      "online"（默认）或 "soon"（显示「即将上线」，不可点击）
   ========================================================= */
window.SITE_HUB = {
  profile: {
    name: "Jasper",
    siteTitle: "Jasper's Agent工作台",
    title: "我的站点总览",
    subtitle: "Everything I build, in one place.",
    description: "这里收录了我做过的各类站点——项目、笔记、工具与实验。挑一个入口，随便逛逛。",
    email: "hello@example.com",
    github: "https://github.com/TrainerTan"
  },

  categories: [
    { id: "all", label: "全部" },
    { id: "project", label: "项目" },
    { id: "writing", label: "笔记与博客" },
    { id: "tool", label: "小工具" },
    { id: "lab", label: "实验场" }
  ],

  sites: [
    {
      title: "Agent 工作台",
      url: "https://trainertan.github.io/overview/",
      description: "Jasper's Agent工作台——各类站点、工具与项目的统一入口。",
      category: "project",
      tags: ["GitHub Pages", "总览"],
      icon: "🛠",
      featured: true
    },
    {
      title: "代码仓库",
      url: "https://github.com/TrainerTan",
      description: "开源项目、练习代码与零散的灵感提交记录。",
      category: "project",
      tags: ["GitHub", "Open Source"],
      icon: "⌘"
    },
    {
      title: "热点追踪",
      url: "https://trainertan.github.io/overview/trends.html",
      description: "来自 digests/ 的 AI 热点信息库，自动分类打标，滚动保留最近 30 天。",
      category: "project",
      tags: ["AI", "热点", "日报"],
      icon: "🔥"
    },
    {
      title: "技能仓库",
      url: "https://trainertan.github.io/overview/skills.html",
      description: "jasper 的实用 AI Agent Skills 合集，按分类介绍每个技能的用途、依赖与使用方式。",
      category: "project",
      tags: ["Agent Skills", "AI", "OpenCode"],
      icon: "🧩"
    },
    {
      title: "重点关注",
      url: "https://trainertan.github.io/overview/focus.html",
      description: "集中跟踪 AAS、AgentsLLM 与蝶动AI导航的版本发布、仓库提交、文档更新与热门技能动态。",
      category: "project",
      tags: ["信息源", "动态追踪", "重点关注"],
      icon: "🎯",
      featured: true
    },
    {
      title: "AgentsLLM",
      url: "https://agentsllm.dev/",
      description: "重点关注的信息源：AI Skills Marketplace，收录带安全扫描状态的开源 Agent Skills / MCP Servers，每日热门与本周新技能同步进入热点追踪。",
      category: "tool",
      tags: ["AI Skills", "信息源", "重点关注"],
      icon: "🧭"
    },
    {
      title: "Agentic Awesome Skills",
      url: "https://aaskills.tech/zh-cn/",
      description: "重点关注的信息源：社区维护的开源 SKILL.md 技能库，配套 AAS Core CLI / MCP，版本与目录动态见重点关注页。",
      category: "tool",
      tags: ["AI Skills", "信息源", "重点关注"],
      icon: "🧠"
    },
    {
      title: "蝶动AI导航",
      url: "https://www.diedong.com/search-ai/",
      description: "重点关注的信息源：中文 AI 项目导航站，覆盖官网、GitHub 源码、定价、技术栈与星标趋势，重点跟踪搜索知识分类与星标飙升榜。",
      category: "tool",
      tags: ["AI 导航", "信息源", "重点关注"],
      icon: "🦋"
    },
    {
      title: "写作与笔记",
      url: "",
      description: "技术总结、读书笔记和一些没来得及分类的想法。",
      category: "writing",
      tags: ["Blog", "Writing"],
      status: "soon"
    },
    {
      title: "效率小工具",
      url: "",
      description: "给自己顺手做的命令行与网页小工具合集。",
      category: "tool",
      tags: ["Tools", "Utility"],
      status: "soon"
    },
    {
      title: "视觉实验场",
      url: "",
      description: "关于排版、动效与交互的 playground，不保证能上线。",
      category: "lab",
      tags: ["CSS", "Design"],
      icon: "✦",
      status: "soon"
    },
    {
      title: "相册 / 收藏夹",
      url: "",
      description: "照片、链接与值得留下的细碎瞬间。",
      category: "writing",
      tags: ["Archive"],
      status: "soon"
    }
  ]
};
