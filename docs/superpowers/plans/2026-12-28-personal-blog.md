# 个人博客实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一个面向专业老师与招聘人员的个人博客首页，先清楚展示现有专业能力，再提供项目、持续成长、写作和联系入口。

**Architecture:** 使用 Astro 生成轻量静态站点。页面组件与个人内容数据分离，Markdown 用于后续文章，首期只发布有真实信息支撑的内容。首页按设计稿的优先级组织内容，并适配窄屏浏览。

**Tech Stack:** Astro、TypeScript、原生 CSS、Astro Content Collections（Markdown）、Node.js 内置测试工具。

**Spec:** `docs/superpowers/specs/2026-12-28-personal-blog-design.md`

## Global Constraints

- 首屏优先呈现作者身份与已有专业能力。
- 明确区分已有能力、接触经历与计划学习内容。
- 不编造项目、成果、联系方式、熟练等级或研究方向。
- 为项目实践、成长记录和写作分别留出入口。
- 兼顾基础可读性、移动端浏览和易于添加内容。

## Review Focus

- 缺少头像、项目或联系方式时，页面仍然完整，不显示虚构内容。测试内容数据为空时相应区块隐藏或呈现中性提示。
- 屏幕变窄时导航与内容仍可读、可操作。检查窄视口下导航换行、卡片溢出和链接触控区域。
- 学习计划的文案不能被误读成已有技能。测试成长区有明确的计划/进行中状态标记。
- 页面导航锚点必须对应真实区块。测试每个导航目标在首页存在。
- 中文标题与较长文本应可读且不造成横向溢出。检查长标题和段落在窄视口中的布局。

---

### Task 1: 建立 Astro 站点骨架与首页导航

**Files:**
- Create: `package.json`
- Create: `astro.config.mjs`
- Create: `tsconfig.json`
- Create: `src/layouts/SiteLayout.astro`
- Create: `src/pages/index.astro`
- Create: `src/styles/global.css`

**Interfaces:**
- Produces: `SiteLayout.astro` 提供站点标题、全局样式、语义化页面框架和首页导航。
- Produces: `index.astro` 提供 `#profile`、`#expertise`、`#projects`、`#growth`、`#writing`、`#contact` 目标区块。

- [ ] **Step 1: 建立 Astro 最小项目并添加验证脚本**

    配置 `npm run dev`、`npm run build`、`npm run check` 和 `npm test`。测试使用 Node.js 内置测试运行器，避免额外测试框架依赖。

- [ ] **Step 2: 创建布局与首页导航**

    建立语义化 header、nav、main、footer。导航链接分别指向六个首页区块，默认加入页面标题和中文描述元信息。

- [ ] **Step 3: 验证基础站点**

    Run: `npm run check && npm run build`
    Expected: 类型与 Astro 检查通过，生成静态首页。

### Task 2: 添加个人资料、专业能力和项目内容

**Files:**
- Create: `src/data/profile.json`
- Create: `src/components/ProfileIntro.astro`
- Create: `src/components/ExpertiseSection.astro`
- Create: `src/components/ProjectSection.astro`
- Create: `src/data/projects.json`
- Create: `tests/content.test.mjs`
- Modify: `src/pages/index.astro`

**Interfaces:**
- `profile.json` 保存作者基本介绍与专业能力条目，条目使用 `category`、`label`、`description`、`status` 字段。
- `projects.json` 保存项目数组，单项包含 `title`、`summary`、可选 `stack` 和可选 `href`。
- 组件从上述数据读取内容，不在组件中重复硬编码个人资料。

- [ ] **Step 1: 编写内容数据测试**

    在 `tests/content.test.mjs` 中验证 JSON 能力数据的状态只使用 `current`、`exposure`、`planned` 三种值，项目链接为可选，并且空项目数组合法。

- [ ] **Step 2: 运行测试确认失败**

    Run: `npm test`
    Expected: FAIL，指出尚未创建的数据文件。

- [ ] **Step 3: 实现个人资料和项目数据**

    按用户已提供的信息录入软件工程本科、即将进入计算机研一、408 相关知识、数学基础、安卓开发、AI 应用，以及 Java、Python、Linux、Spring 的接触经历。Vue、Docker、算法和英语口语作为计划方向。项目列表初始为空，不虚构项目。

- [ ] **Step 4: 实现首屏与专业能力区块**

    首屏突出身份和当前能力。能力区按计算机基础、数学基础、开发实践、AI 应用分组，接触经历单独标注。

- [ ] **Step 5: 实现项目区块并验证空内容状态**

    有项目时显示项目卡片。项目为空时保留项目区块锚点并给出简短的中性说明，不出现示例或虚构项目。

- [ ] **Step 6: 运行内容测试和站点检查**

    Run: `npm test && npm run check && npm run build`
    Expected: 全部测试通过，首页生成成功。

### Task 3: 添加成长与写作入口并完成响应式样式

**Files:**
- Create: `src/components/GrowthSection.astro`
- Create: `src/components/WritingSection.astro`
- Create: `src/components/ContactSection.astro`
- Create: `src/data/growth.json`
- Create: `src/data/contact.json`
- Create: `src/content.config.ts`
- Create: `src/content/writing/hello-world.md`
- Modify: `src/pages/index.astro`
- Modify: `src/styles/global.css`
- Modify: `tests/content.test.mjs`

**Interfaces:**
- `GrowthSection.astro` 接收学习项目列表，逐条展示计划状态。
- `contact.json` 保存可选的联系或外部资料链接。无可发布链接时展示中性补充提示，不编造联系方式。
- `WritingSection.astro` 从写作内容集合读取标题、摘要、日期和文章路径。
- Markdown 文章集合以 `title`、`description`、`pubDate` 为必需字段。

- [ ] **Step 1: 为学习状态与文章元数据写测试**

    验证成长项目均带有计划或进行中状态；文章集合字段可解析，首页写作入口使用真实文章数据；空联系数据不会生成虚构链接。

- [ ] **Step 2: 运行测试确认失败**

    Run: `npm test`
    Expected: FAIL，指出成长、联系与文章数据接口尚未实现。

- [ ] **Step 3: 添加成长与写作内容**

    展示 Vue、Docker、算法和英语口语为计划方向。添加一篇明确作为博客介绍的简短首篇文章，不添加未经用户提供的个人经历或项目。

- [ ] **Step 4: 实现成长区与写作区**

    首页成长区简洁展示计划和进展状态。写作区展示文章标题、摘要和阅读链接。

- [ ] **Step 5: 完成响应式与可读性样式**

    为桌面和窄屏设置清晰的标题层级、内容宽度、间距、对比度、键盘焦点样式与可点击链接状态。确保窄屏没有横向溢出。

- [ ] **Step 6: 完成构建和窄屏验证**

    Run: `npm test && npm run check && npm run build`
    Expected: 全部通过。启动开发服务器，在桌面宽度与窄屏宽度检查导航锚点、长中文文本、空项目状态和键盘焦点。

## 自检

- 设计稿中的目标读者和首屏能力优先级由 Task 2 实现。
- 现有能力、接触经历和计划方向由数据状态与成长区分开呈现。
- 项目空状态、文章入口与联系区块锚点均有覆盖。
- 移动端、可读性和导航锚点列入测试与最终检查。
- 技术栈与首篇文章是本计划的实现选择，设计稿没有要求特定平台或文章内容。
