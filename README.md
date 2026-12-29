# 个人博客

Astro 静态博客。页面内容都在项目文件中维护，构建后可部署到 Cloudflare Pages、GitHub Pages 等静态托管服务。

## 日常修改

### 首屏个人名片

打开 `src/data/site.json`，只填写愿意公开的信息。推送到 `main` 后 GitHub Actions 会自动发布。

- `profile.name` 填姓名，`profile.nickname` 填网名。只填网名也可以，两项留空时显示「关于我」。
- 换头像时，直接用新照片覆盖项目根目录的 `picture/avatar.jpg`，保持小写文件名和 JPG 格式，建议使用方形图片。无需修改 `site.json`。只有这张图会作为头像引入。缺少它时才读取 `profile.avatar` 指定的 `public` 文件，仍无图片则显示默认山景。
- 首次发布要将名片相关源码和 `picture/avatar.jpg` 一起提交。此后只需提交这张新图并推送到 `main`，等待 GitHub Actions 完成。图片内容有变化时，构建会自动更新头像地址。直接查看本地 `dist` 前需重新运行 `npm run build`。
- `profile.headline`、`profile.focus`、`profile.intro` 控制首屏标题两行和简介，`education` 控制名片中的教育背景。
- `contactLinks` 同时更新首屏和页尾。每项用 `label` 填平台名称，`handle` 填要显示的账号，`href` 填完整主页链接或 `mailto:` 邮件链接。只填账号会显示可复制的文字，账号和链接均留空则隐藏该行。可自行增删平台。
- 本地运行 `npm run build` 后，双击 `dist/index.html` 审查。发布前请确认 `public` 中的文件均可公开。

### 修改个人介绍、专业能力、项目、成长计划和联系方式

编辑 `src/data/site.json`。这个文件集中放置首页会经常更新的信息：

- `education` 是首页身份介绍。
- `expertise` 是专业能力。每项的 `status` 可用 `current`（现有基础）或 `exposure`（接触经历）。
- `projects` 是项目列表，每个项目可填写 `title`、`summary`、`stack` 和 `href`。
- `growth` 是成长计划，`status` 可用 `planned` 或 `in-progress`。
- `contactLinks` 是公开联系入口，可添加 `{ "label": "GitHub", "href": "https://..." }`。

### 添加文章

在 `src/content/writing/` 新建 Markdown 文件，例如 `my-note.md`：

```markdown
---
title: 文章标题
description: 一句话摘要
pubDate: 2027-01-01
---

在这里用 Markdown 写正文。
```

### 本地预览

```powershell
npm install
$env:ASTRO_TELEMETRY_DISABLED='1'
npm run dev
```

## 发布到外网

本项目生成纯静态文件，输出目录是 `dist`。发布需要一个托管服务账号或已配置的代码仓库。

构建后的页面资源路径使用相对地址，既可以直接打开 `dist/index.html` 预览，也可以部署到静态托管服务。文章页面位于 `dist/writing/` 下。

### Cloudflare Pages 手动发布

1. 在本机运行 `npm run build`。
2. 登录 Cloudflare，进入 Workers & Pages，创建 Pages 项目并选择 Direct Upload。
3. 上传项目生成的 `dist` 目录。
4. 发布后 Cloudflare 会提供一个 `*.pages.dev` 公网地址。之后更新内容时，重新构建并上传新的 `dist`。

### 连接 Git 仓库自动发布

把项目推送到 GitHub 或 GitLab 后，在 Cloudflare Pages 创建项目并连接该仓库。构建命令填写 `npm run build`，输出目录填写 `dist`。此后每次推送代码都会自动重新部署。

也可以在托管服务的域名设置中绑定自己的域名。部署完成前，改动只会存在本地文件中，外网无法访问。
