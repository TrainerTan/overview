# Overview · 站点总览

用于集中存放与跳转你的各类站点页面（项目、笔记、工具、实验等）的导航入口页。零依赖纯静态站点，可直接部署到 GitHub Pages。

## 特性

- 站点目录：搜索（快捷键 `/`）、分类筛选、卡片网格，支持「即将上线」状态
- 数据与页面分离：所有站点集中配置在 `sites.js`，新增站点无需改动 HTML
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

## 部署到 GitHub Pages

所有资源均使用相对路径，既可放在仓库根目录，也可作为子目录（如 `https://<username>.github.io/overview/`）部署：

1. 将 `overview/` 内的文件推送到 `<username>.github.io` 仓库的 `overview/` 目录（或根目录）
2. 在仓库 **Settings → Pages → Build and deployment** 中选择 **Deploy from a branch**，指向对应分支
3. 等待数分钟后访问 `https://<username>.github.io/overview/`

## 文件结构

```
overview/
├── index.html          # 页面结构
├── styles.css          # 设计变量与所有样式
├── app.js              # 主题切换、目录渲染、搜索与筛选
├── sites.js            # 站点与分类配置（日常编辑这里）
├── llms.txt            # 面向 LLM 的站点说明与入口索引
├── assets/favicon.svg  # 站点图标
└── README.md
```
