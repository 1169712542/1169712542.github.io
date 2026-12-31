import { formatEdit, continueList } from './markdown.mjs';
import { createArticlePreview } from './article-preview.mjs';
const $ = (selector) => document.querySelector(selector);
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
let token = location.hash.slice(1) || sessionStorage.getItem('studio-token');
if (token) {
  sessionStorage.setItem('studio-token', token);
  history.replaceState(null, '', location.pathname);
}
let model = null,
  section = 'profile',
  activeArticle = null,
  dirty = false,
  saving = false,
  loadingPreview = false,
  previewTimer,
  revision = 0,
  readyToPublish = null;
const nav = [
  ['profile', '⌖', '个人资料'],
  ['expertise', '◈', '专业能力'],
  ['projects', '□', '项目实践'],
  ['growth', '↗', '持续成长'],
  ['writing', '✎', '文章管理'],
  ['contact', '◎', '联系方式'],
  ['settings', '⚙', '网站设置'],
];
const keyStatus = {
  expertise: ['current', 'exposure', 'planned'],
  growth: ['planned', 'in-progress', 'completed'],
};
const statusText = {
  current: '现有基础',
  exposure: '接触经历',
  planned: '计划中',
  'in-progress': '进行中',
  completed: '已完成',
};
async function api(path, body) {
  const r = await fetch(
    '/api/' + path,
    body === undefined
      ? { headers: { 'x-studio-token': token } }
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-studio-token': token },
          body: JSON.stringify(body),
        },
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error || '请求失败');
  return data;
}
function setStatus(text, kind = 'saved') {
  $('#undo-button').disabled = !dirty;
  const el = $('#save-status');
  el.className = 'save-status ' + kind;
  el.lastElementChild.textContent = text;
}
function toast(text, error = false) {
  const n = document.createElement('div');
  n.className = 'toast' + (error ? ' error' : '');
  n.textContent = text;
  $('#toast-region').append(n);
  setTimeout(() => n.remove(), 4200);
}
let draftTimer, draftSaving;
function setDirty() {
  if (!model) return;
  dirty = true;
  setStatus('有未保存的修改', 'dirty');
  $('#save-button').disabled = false;
  revision++;
  clearTimeout(previewTimer);
  if (liveWriting()) reader.update(active(), model.settings, 150);
  else previewTimer = setTimeout(updatePreview, 550);
  if (section === 'writing') {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(async () => {
      if (saving || !dirty || !model.articles.some((a) => a.draft)) return;
      const rev = revision;
      try {
        await draftSaving?.catch(() => {});
        if (!dirty || saving) return;
        draftSaving = api('drafts', {
          revision: model.revision,
          draftRevision: model.draftRevision,
          articles: model.articles.filter((a) => a.draft),
        }).then((data) => {
          model.draftRevision = data.draftRevision;
        });
        await draftSaving;
        if (rev === revision && dirty) setStatus('本地草稿已暂存 · 其他改动请保存', 'dirty');
      } catch (e) {
        toast(e.message, true);
      }
    }, 850);
  }
}
function setPath(path, value) {
  const parts = path.split('.');
  let target = model;
  for (const part of parts.slice(0, -1)) target = target[part];
  target[parts.at(-1)] = value;
}
function field(
  label,
  path,
  value,
  {
    type = 'text',
    placeholder = '',
    full = false,
    help = '',
    options = null,
    rows = 3,
    step = null,
    min = null,
    max = null,
  } = {},
) {
  const id = 'f-' + path.replace(/[^a-z0-9]/gi, '-') + '-' + Math.random().toString(36).slice(2, 6);
  let input;
  if (options) {
    input =
      '<select id="' +
      id +
      '" data-path="' +
      esc(path) +
      '">' +
      options
        .map(
          ([v, t]) =>
            '<option value="' +
            esc(v) +
            '" ' +
            (String(value) === String(v) ? 'selected' : '') +
            '>' +
            esc(t) +
            '</option>',
        )
        .join('') +
      '</select>';
  } else if (type === 'textarea')
    input =
      '<textarea id="' +
      id +
      '" data-path="' +
      esc(path) +
      '" rows="' +
      rows +
      '" placeholder="' +
      esc(placeholder) +
      '">' +
      esc(value) +
      '</textarea>';
  else
    input =
      '<input id="' +
      id +
      '" data-path="' +
      esc(path) +
      '" type="' +
      type +
      '" value="' +
      esc(value) +
      '" placeholder="' +
      esc(placeholder) +
      '"' +
      (step ? ' step="' + step + '"' : '') +
      (min !== null ? ' min="' + min + '"' : '') +
      (max !== null ? ' max="' + max + '"' : '') +
      '>';
  return (
    '<label class="field' +
    (full ? ' full' : '') +
    '" for="' +
    id +
    '"><span>' +
    esc(label) +
    '</span>' +
    input +
    (help ? '<small>' + esc(help) + '</small>' : '') +
    '</label>'
  );
}
function page(title, subtitle, kicker, body) {
  $('#editor').innerHTML =
    '<div class="editor-inner"><p class="page-kicker">' +
    esc(kicker) +
    '</p><h1 class="page-heading">' +
    esc(title) +
    '</h1><p class="page-subtitle">' +
    esc(subtitle) +
    '</p>' +
    body +
    '</div>';
}
function card(title, content, { index = '', hint = '' } = {}) {
  return (
    '<section class="section-card"><header class="card-title"><div><h2>' +
    esc(title) +
    '</h2>' +
    (hint ? '<p>' + esc(hint) + '</p>' : '') +
    '</div>' +
    (index ? '<span class="card-index">' + esc(index) + '</span>' : '') +
    '</header>' +
    content +
    '</section>'
  );
}
function navIcon(id, fallback) {
  const icons = {
    profile: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0',
    expertise: 'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
    projects: 'M3 7h18v13H3zM8 7V4h8v3M3 12h18M11 12v2h2v-2',
    growth: 'M3 20h18M5 16v-3m6 3v-6m6 6V9M3 10l6-5 4 2 7-5m-5 0h5v5',
    writing: 'M13 4H4v16h16v-8M8 16l1-4L19 2l3 3-10 10zM16 5l3 3',
    contact: 'M3 5h18v14H3zM3 6l9 7 9-7',
    settings:
      'M4 6h6m4 0h6M4 12h10m4 0h2M4 18h2m4 0h10M14 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM18 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM10 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  };
  return icons[id]
    ? '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="' +
        icons[id] +
        '"/></svg>'
    : fallback;
}
function renderNav() {
  const area = $('#navigation');
  area.innerHTML = '';
  for (const [id, icon, name] of nav) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', name);
    button.title = name;
    button.className = 'side-item' + (id === section ? ' active' : '');
    button.innerHTML =
      '<span class="side-icon" aria-hidden="true">' +
      navIcon(id, icon) +
      '</span><span class="side-name">' +
      name +
      '</span>' +
      (id === 'expertise'
        ? '<span class="side-count">' + model.site.expertise.length + '</span>'
        : id === 'projects' && model.site.projects.length
          ? '<span class="side-count">' + model.site.projects.length + '</span>'
          : '');
    button.addEventListener('click', () => {
      const wasWriting = liveWriting();
      section = id;
      document.body.classList.remove('show-site');
      renderNav();
      renderEditor();
      $('.editor-pane').scrollTop = 0;
      if (id !== 'writing') {
        if (wasWriting) updatePreview();
        else goSection();
      }
    });
    area.append(button);
  }
  $('#extra-navigation').innerHTML =
    '<button type="button" class="side-item" id="history-button"><span class="side-icon">◷</span><span class="side-name">发布记录</span></button>';
  $('#history-button').addEventListener('click', showHistory);
}
function startCard(title, idx, hint, content, actions = '') {
  return (
    '<section class="section-card"><header class="card-title"><div><h2>' +
    esc(title) +
    '</h2>' +
    (hint ? '<p>' + esc(hint) + '</p>' : '') +
    '</div><span class="card-index">' +
    esc(idx || '') +
    '</span></header>' +
    content +
    actions +
    '</section>'
  );
}
function renderProfile() {
  const p = model.site.profile,
    src = model.avatar || '/picture/avatar.jpg?studio=' + revision;
  page(
    '个人资料',
    '编辑首页名片和自我介绍，右侧可查看桌面与手机效果。',
    'PROFILE / YOUR INTRODUCTION',
    startCard(
      '头像',
      '01',
      '只在首页个人名片展示',
      '<div class="avatar-row"><img class="avatar-preview" id="avatar-preview" src="' +
        esc(src) +
        '" alt="头像预览">' +
        '<div class="avatar-tools"><label class="upload-button">↥ 更换头像<input id="avatar-upload" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></label>' +
        '<span class="avatar-tip">拖入照片，拖动头像调整裁剪位置。</span><label class="image-control"><span>缩放</span><input id="avatar-zoom" class="range" type="range" min="100" max="240" value="' +
        zoomValue +
        '"><span id="zoom-value">' +
        zoomValue +
        '%</span></label></div></div>',
    ) +
      card(
        '基本信息',
        '<div class="fields">' +
          field('姓名', 'site.profile.name', p.name) +
          field('网名', 'site.profile.nickname', p.nickname) +
          field('教育背景', 'site.education', model.site.education, { full: true }) +
          '</div>',
      ) +
      card(
        '首屏介绍',
        '<div class="fields">' +
          field('主标题', 'site.profile.headline', p.headline, { full: true }) +
          field('副标题', 'site.profile.focus', p.focus, { full: true }) +
          field('个人简介', 'site.profile.intro', p.intro, { type: 'textarea', full: true, rows: 4 }) +
          '</div>',
      ) +
      card(
        '编辑提示',
        '<div class="settings-note">建议写清楚你的专业背景、主要能力和当前关注方向。预览会随修改自动刷新。</div>',
      ),
  );
}
function itemActions(type, index, count) {
  return (
    '<div class="card-actions"><button type="button" class="icon-button" data-action="up" data-type="' +
    type +
    '" data-index="' +
    index +
    '" aria-label="上移" ' +
    (index === 0 ? 'disabled' : '') +
    '>↑</button><button type="button" class="icon-button" data-action="down" data-type="' +
    type +
    '" data-index="' +
    index +
    '" aria-label="下移" ' +
    (index === count - 1 ? 'disabled' : '') +
    '>↓</button><button type="button" class="icon-button danger" data-action="delete" data-type="' +
    type +
    '" data-index="' +
    index +
    '" aria-label="删除">×</button></div>'
  );
}
function rows(type, items) {
  if (!items.length)
    return '<div class="empty-state"><strong>这里还没有内容</strong>点击下面的按钮添加第一项，保存后才会显示在网站上。</div>';
  return items
    .map((item, i) => {
      let content = '';
      if (type === 'expertise')
        content =
          '<div class="data-card-fields">' +
          field('分类', 'row.category', item.category) +
          field('能力状态', 'row.status', item.status, {
            options: keyStatus.expertise.map((v) => [v, statusText[v]]),
          }) +
          field('能力名称', 'row.label', item.label, { full: true }) +
          field('说明', 'row.description', item.description, { type: 'textarea', full: true, rows: 3 }) +
          '</div>';
      if (type === 'projects')
        content =
          '<div class="data-card-fields">' +
          field('项目名称', 'row.title', item.title, { full: true }) +
          field('项目简介', 'row.summary', item.summary, { type: 'textarea', full: true, rows: 3 }) +
          '<div class="field full"><span>技术栈</span><div class="tag-box">' +
          (item.stack || [])
            .map(
              (t, j) =>
                '<button class="tag" type="button" data-remove-tag="' + j + '">' + esc(t) + ' ×</button>',
            )
            .join('') +
          '<input class="tag-add" aria-label="添加技术栈" placeholder="输入技术，按回车添加"></div></div>' +
          field('项目链接', 'row.href', item.href || '', { full: true, placeholder: 'https://' }) +
          '</div>';
      if (type === 'growth')
        content =
          '<div class="data-card-fields">' +
          field('方向名称', 'row.label', item.label, { full: true }) +
          field('进度', 'row.status', item.status, {
            options: keyStatus.growth.map((v) => [v, statusText[v]]),
          }) +
          field('计划说明', 'row.detail', item.detail, { type: 'textarea', full: true, rows: 2 }) +
          '</div>';
      if (type === 'contactLinks')
        content =
          '<div class="data-card-fields">' +
          field('平台名称', 'row.label', item.label) +
          field('显示账号', 'row.handle', item.handle || '') +
          field('主页链接', 'row.href', item.href || '', { full: true, placeholder: 'https:// 或 mailto:' }) +
          '</div>';
      return (
        '<article class="data-card"><div class="data-card-head"><span class="drag-mark">⠿</span><strong>' +
        esc(type === 'projects' ? item.title : type === 'expertise' ? item.label : item.label) +
        '</strong>' +
        itemActions(type, i, items.length) +
        '</div>' +
        content +
        '</article>'
      );
    })
    .join('');
}
function renderList(kind, title, subtitle, items, adder) {
  const help =
    kind === 'expertise'
      ? '拖动左侧手柄调整顺序，同一分类的能力会合并展示。'
      : kind === 'projects'
        ? '只展示已完成并愿意公开的项目。'
        : kind === 'growth'
          ? '状态可以随学习进展调整。'
          : '只填写愿意公开的信息，链接可以留空。';
  page(
    title,
    subtitle,
    kind.toUpperCase() + ' / EDIT AND ORGANIZE',
    card(
      title + '列表',
      '<div class="settings-note">' +
        help +
        '</div><div class="list-body">' +
        rows(kind, items) +
        '</div>' +
        '<button class="add-button" type="button" data-add="' +
        kind +
        '">＋ ' +
        adder +
        '</button>',
      { hint: items.length + ' 项内容' },
    ),
  );
}
function renderExpertise() {
  renderList('expertise', '专业能力', '展示已有知识基础和实践能力。', model.site.expertise, '添加专业能力');
}
function renderProjects() {
  renderList(
    'projects',
    '项目实践',
    '记录做过的项目、技术选择和可复现成果。',
    model.site.projects,
    '添加项目',
  );
}
function renderGrowth() {
  renderList('growth', '持续成长', '让读者看到你接下来的学习方向和行动。', model.site.growth, '添加成长计划');
}
function renderContact() {
  renderList(
    'contactLinks',
    '联系方式',
    '管理主页名片、页尾和宇宙模式中的联系入口。',
    model.site.contactLinks,
    '添加联系方式',
  );
}
function active() {
  return activeArticle;
}
function selectArticle(index) {
  activeArticle = model.articles[index] || null;
  renderEditor();
}

function articleOptions() {
  return model.articles
    .map(
      (a, i) =>
        `<option value="${i}" ${a === active() ? 'selected' : ''}>${esc(a.title || a.slug)}${a.draft ? ' · 草稿' : ''}</option>`,
    )
    .join('');
}
function renderWriting() {
  activeArticle ??= model.articles[0] || null;
  const article = active();
  const picker = `
    <div class="writing-head">
      <h1 class="page-heading">文章管理</h1>
      <button class="button secondary" type="button" data-action="new-article">＋ 新建文章</button>
    </div>
    ${
      article
        ? `<div class="writing-picker">
      <select aria-label="切换文章" id="article-list">${articleOptions()}</select>
      <button type="button" class="text-button remove-article" data-action="delete" data-type="articles" data-index="${model.articles.indexOf(article)}">删除文章</button>
    </div>`
        : ''
    }`;
  const editor = $('#editor');
  if (!article) {
    editor.innerHTML =
      '<div class="editor-inner">' + picker + '<div class="empty-state">新建一篇文章，开始写作。</div></div>';
    return;
  }
  const buttons = [
    ['bold', '<b>B</b><span>加粗</span>', '加粗 · Ctrl+B'],
    ['italic', '<i>I</i><span>斜体</span>', '斜体 · Ctrl+I'],
    ['strike', '<s>删除线</s>', '删除线'],
    ['h2', 'H2<span>标题</span>', '二级标题'],
    ['h3', 'H3<span>标题</span>', '三级标题'],
    ['quote', '引用', '引用段落'],
    ['link', '链接', '插入链接 · Ctrl+K'],
    ['bullets', '列表', '无序列表'],
    ['ordered', '编号', '有序列表'],
    ['task', '任务', '任务清单'],
    ['inline', '<span>行内</span>代码', '行内代码'],
    ['block', '代码块', '插入代码块'],
    ['table', '表格', '插入表格'],
    ['rule', '分割线', '插入分割线'],
  ]
    .map(
      ([command, label, title]) =>
        `<button class="tool" type="button" data-md="${command}" aria-label="${title}" title="${title}">${label}</button>`,
    )
    .join('');
  editor.innerHTML = `<div class="editor-inner">
    ${picker}
    <section class="writing-sheet">
      <input class="writing-title" aria-label="文章标题" data-path="article.title" value="${esc(article.title)}" placeholder="文章标题">
      <div class="writing-controls">
        <label><input id="draft-toggle" type="checkbox" ${article.draft ? 'checked' : ''}> 仅存为本地草稿</label>
        <button class="text-button mobile-jump" id="jump-article" type="button">查看预览 ↓</button>
      </div>
      <details class="note-info" ${article.description ? '' : 'open'}>
        <summary>摘要、日期与地址</summary>
        <div class="fields">
          ${field('文章摘要', 'article.description', article.description, { type: 'textarea', full: true, rows: 2, placeholder: '一句话概括这篇文章' })}
          ${field('发布日期', 'article.pubDate', article.pubDate, { type: 'date' })}
          ${field('文章地址', 'article.slug', article.slug, { help: '小写英文、数字与连字符' })}
        </div>
      </details>
      <div class="article-toolbar" role="group" aria-label="Markdown 格式工具">${buttons}</div>
      <textarea id="article-body" aria-label="Markdown 正文" class="markdown-editor" placeholder="在这里写下你的想法……"></textarea>
      <div class="writing-controls writing-foot">
        <details><summary>Markdown 提示</summary>
        <p>回车换行，空行分段。列表末尾回车续写，再按一次结束列表。选中文字后点击加粗、斜体或删除线，再点一次可取消。选中多行可批量设置标题、列表或引用。</p>
        <p>把任务前的 [ ] 改成 [x] 即可标记完成。Ctrl / ⌘ + B 加粗，I 斜体，K 插入链接，Z 撤销，S 保存。</p>
        </details>
        <span id="char-count">${article.body.length} 字符</span>
      </div>
    </section>
  </div>`;
  $('#article-body').value = article.body;
}
function updateArticleTab() {
  const a = active(),
    tab = $('#article-list option:checked');
  if (tab && a) tab.textContent = (a.title || a.slug) + (a.draft ? ' · 草稿' : '');
}
function renderSettings() {
  const s = model.settings;
  page(
    '网站设置',
    '调整浏览器标题、区块文案和宇宙模式速度。常用文字都能直接编辑。',
    'SETTINGS / SITE STYLE',
    card(
      '浏览器与导航',
      '<div class="fields">' +
        field('浏览器标签标题', 'settings.title', s.title, { full: true }) +
        field('搜索摘要', 'settings.description', s.description, { type: 'textarea', full: true, rows: 2 }) +
        field('首页品牌', 'settings.brand', s.brand) +
        field('个人资料眉题', 'settings.eyebrow', s.eyebrow) +
        field('第二行专业标识', 'settings.eyebrowSecondary', s.eyebrowSecondary) +
        field('首屏按钮文字', 'settings.profileAction', s.profileAction) +
        field('专业能力标题', 'settings.expertiseTitle', s.expertiseTitle) +
        field('项目标题', 'settings.projectsTitle', s.projectsTitle) +
        field('成长标题', 'settings.growthTitle', s.growthTitle) +
        field('写作标题', 'settings.writingTitle', s.writingTitle) +
        field('写作导航', 'settings.writingNav', s.writingNav) +
        field('联系标题', 'settings.contactTitle', s.contactTitle) +
        field('联系导航', 'settings.contactNav', s.contactNav) +
        '</div>',
    ) +
      card(
        '板块说明与页脚',
        '<div class="fields">' +
          field('成长计划说明', 'settings.growthIntro', s.growthIntro, {
            type: 'textarea',
            full: true,
            rows: 2,
          }) +
          field('写作板块说明', 'settings.writingIntro', s.writingIntro, {
            type: 'textarea',
            full: true,
            rows: 2,
          }) +
          field('项目为空时的标题', 'settings.projectEmptyTitle', s.projectEmptyTitle) +
          field('项目为空时的说明', 'settings.projectEmptyText', s.projectEmptyText, {
            type: 'textarea',
            full: true,
            rows: 2,
          }) +
          field('没有联系方式时的说明', 'settings.contactEmpty', s.contactEmpty, { full: true }) +
          field('页脚名称', 'settings.footerName', s.footerName) +
          field('页脚标语', 'settings.footerText', s.footerText) +
          '</div>',
      ) +
      card(
        '宇宙模式',
        '<div class="fields">' +
          field('启用宇宙模式', 'settings.cosmicEnabled', String(s.cosmicEnabled), {
            options: [
              ['true', '启用'],
              ['false', '关闭'],
            ],
          }) +
          field('卫星轨道速度（度/秒）', 'settings.orbitSpeed', s.orbitSpeed, {
            type: 'number',
            min: 0,
            max: 30,
            step: 0.5,
          }) +
          field('地球自转速度（度/秒）', 'settings.globeSpeed', s.globeSpeed, {
            type: 'number',
            min: 0,
            max: 30,
            step: 0.5,
          }) +
          '<div class="settings-note full">保存后可在右侧预览切换。自转速度设为 0 会停住对应天体。</div></div>',
      ),
  );
}
function renderEditor() {
  if (!model) return;
  (
    ({
      profile: renderProfile,
      expertise: renderExpertise,
      projects: renderProjects,
      growth: renderGrowth,
      writing: renderWriting,
      contact: renderContact,
      settings: renderSettings,
    })[section] || renderProfile
  )();
  document.body.classList.toggle('writing-mode', section === 'writing');
  bindFields();
  if (liveWriting()) reader.update(active(), model.settings);
}
function bindFields() {
  for (const input of $('#editor').querySelectorAll('[data-path]')) {
    input.addEventListener('input', () => updateField(input));
  }
  for (const button of $('#editor').querySelectorAll('[data-action]'))
    button.addEventListener('click', () =>
      act(button.dataset.action, button.dataset.type, Number(button.dataset.index)),
    );
  for (const b of $('#editor').querySelectorAll('[data-add]'))
    b.addEventListener('click', () => addItem(b.dataset.add));
  bindWritingTools();
  $('#editor')
    .querySelector('#article-body')
    ?.addEventListener('input', (e) => {
      active().body = e.target.value;
      $('#char-count').textContent = e.target.value.length + ' 字符';
      setDirty();
    });
  $('#editor')
    .querySelector('#draft-toggle')
    ?.addEventListener('change', (e) => {
      active().draft = e.target.checked;
      if (active().draft) active().draftId ??= crypto.randomUUID();
      updateArticleTab();
      setDirty();
    });
  $('#editor').querySelector('#avatar-upload')?.addEventListener('change', uploadAvatar);
  const avatar = $('#avatar-preview');
  if (avatar) {
    avatar.draggable = false;
    const box = avatar.closest('.avatar-row');
    box.ondragover = (e) => e.preventDefault();
    box.ondrop = (e) => {
      e.preventDefault();
      uploadAvatar({ target: e.dataTransfer });
    };
    avatar.onpointerdown = async (e) => {
      if (!avatarSource) avatarSource = await createImageBitmap(avatar);
      if (!avatar.isConnected || !(e.buttons & 1)) return;
      try {
        avatar.setPointerCapture(e.pointerId);
      } catch {
        return;
      }
      const start = [panX, panY, e.clientX, e.clientY],
        size = (Math.min(avatarSource.width, avatarSource.height) * 100) / zoomValue;
      const pan = (p, d, w) =>
        Math.max(0, Math.min(1, p - (d * size) / Math.max(1, w - size) / avatar.clientWidth));
      avatar.onpointermove = (event) => {
        if (!avatar.hasPointerCapture(event.pointerId)) return;
        panX = pan(start[0], event.clientX - start[2], avatarSource.width);
        panY = pan(start[1], event.clientY - start[3], avatarSource.height);
        drawAvatar();
      };
    };
    $('#avatar-zoom').oninput = async () => {
      if (!avatarSource) avatarSource = await createImageBitmap(avatar);
      drawAvatar();
    };
  }

  let from = -1;
  $('#editor')
    .querySelectorAll('.data-card')
    .forEach((card, i) => {
      const tag = card.querySelector('.tag-add');
      if (tag) {
        const project = model.site.projects[i];
        project.stack ??= [];
        const commit = () => {
          const parts = tag.value
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean);
          if (!parts.length) return;
          project.stack = [...new Set([...project.stack, ...parts])];
          tag.value = '';
          setDirty();
          const box = tag.parentElement;
          box.querySelectorAll('.tag').forEach((b) => b.remove());
          project.stack.forEach((text, j) => {
            const b = document.createElement('button');
            b.className = 'tag';
            b.type = 'button';
            b.textContent = text + ' ×';
            b.onclick = () => {
              project.stack.splice(j, 1);
              setDirty();
              renderEditor();
            };
            box.insertBefore(b, tag);
          });
        };
        tag.onkeydown = (e) => {
          if (!e.isComposing && ['Enter', ',', '，'].includes(e.key)) {
            e.preventDefault();
            commit();
          }
        };
        tag.oninput = () => {
          if (/[,，]$/.test(tag.value)) commit();
        };
        tag.onblur = commit;
        for (const b of card.querySelectorAll('[data-remove-tag]'))
          b.onclick = () => {
            project.stack.splice(Number(b.dataset.removeTag), 1);
            setDirty();
            renderEditor();
          };
      }
      const handle = card.querySelector('.drag-mark');
      handle.draggable = true;
      handle.ondragstart = (e) => {
        from = i;
        e.dataTransfer.setData('text/plain', String(i));
      };
      handle.ondragend = () => {
        from = -1;
      };
      card.ondragover = (e) => {
        if (from >= 0) e.preventDefault();
      };
      card.ondrop = (e) => {
        e.preventDefault();
        if (from < 0 || from === i) return;
        const a = model.site[section === 'contact' ? 'contactLinks' : section];
        a.splice(i, 0, ...a.splice(from, 1));
        setDirty();
        renderEditor();
      };
    });
}
function updateField(el) {
  const value = el.type === 'checkbox' ? el.checked : el.value,
    path = el.dataset.path;
  if (path.startsWith('article.')) {
    const key = path.slice(8);
    active()[key] = value;
    updateArticleTab();
  } else if (path.startsWith('row.')) {
    const parts = path.split('.'),
      article = el.closest('.data-card');
    const index = [...article.parentElement.querySelectorAll(':scope > .data-card')].indexOf(article);
    const target = model.site[section === 'contact' ? 'contactLinks' : section][index];
    if (!target) return;
    const k = parts[1];
    target[k] = value;
    article.querySelector('.data-card-head strong').textContent =
      section === 'projects' ? target.title : target.label;
  } else
    setPath(
      path,
      path === 'settings.cosmicEnabled' ? value === 'true' : el.type === 'number' ? Number(value) : value,
    );
  setDirty();
}
function arrFor(type) {
  return type === 'articles' ? model.articles : model.site[type];
}
function act(action, type, index) {
  const array = arrFor(type);
  if (!array) return;
  if (action === 'delete') {
    if (type === 'articles' && !confirm('删除这篇文章？公开文章会在保存后从网站移除。')) return;
    array.splice(index, 1);
    if (type === 'articles') activeArticle = array[Math.min(index, array.length - 1)] || null;
  } else {
    const target = index + (action === 'up' ? -1 : 1);
    if (target < 0 || target >= array.length) return;
    [array[index], array[target]] = [array[target], array[index]];
  }
  setDirty();
  renderNav();
  renderEditor();
}
function addItem(type) {
  const defaults = {
    expertise: {
      category: '新分类',
      label: '新的专业能力',
      description: '填写能力介绍。',
      status: 'current',
    },
    projects: { title: '新项目', summary: '介绍项目目标、实现过程和成果。', stack: [], href: '' },
    growth: { label: '新的学习方向', detail: '说明计划与行动。', status: 'planned' },
    contactLinks: { label: '平台名称', handle: '', href: '' },
  };
  model.site[type].push(defaults[type]);
  setDirty();
  renderNav();
  renderEditor();
  [...$('#editor').querySelectorAll('.data-card')].at(-1)?.querySelector('input')?.focus();
}
function createArticle() {
  let slug = 'new-note',
    n = 2;
  while (model.articles.some((a) => a.slug === slug)) slug = 'new-note-' + n++;
  const a = {
    slug,
    title: '新的文章',
    description: '',
    pubDate: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10),
    body: '',
    draft: true,
    draftId: crypto.randomUUID(),
  };
  model.articles.push(a);
  activeArticle = a;
  document.body.classList.remove('show-site');
  setDirty();
  renderEditor();
  $('.writing-title').select();
}
let avatarSource = null,
  panX = 0.5,
  panY = 0.5,
  zoomValue = 100;
async function uploadAvatar(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 12 * 1024 * 1024) {
    toast('图片原始文件超过 12 MB，请先压缩后再上传。', true);
    return;
  }
  try {
    avatarSource?.close();
    avatarSource = await createImageBitmap(file);
    panX = panY = 0.5;
    $('#avatar-zoom').value = '100';
    drawAvatar();
  } catch {
    toast('图片无法读取，请尝试 JPG、PNG、WebP 或 AVIF。', true);
  }
}
function drawAvatar() {
  if (!avatarSource) return;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const zoom = Number($('#avatar-zoom').value) / 100,
    size = Math.min(avatarSource.width, avatarSource.height) / zoom;
  zoomValue = Math.round(zoom * 100);
  const x = (avatarSource.width - size) * panX,
    y = (avatarSource.height - size) * panY;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f2f2ed';
  ctx.fillRect(0, 0, 512, 512);
  ctx.drawImage(avatarSource, x, y, size, size, 0, 0, 512, 512);
  model.avatar = canvas.toDataURL('image/jpeg', 0.9);
  $('#avatar-preview').src = model.avatar;
  $('#zoom-value').textContent = Math.round(zoom * 100) + '%';
  setDirty();
}
const reader = createArticlePreview($('#article-preview'), $('#article-state'), api);
function liveWriting() {
  return section === 'writing' && !document.body.classList.contains('show-site');
}
function showWebsite(on) {
  document.body.classList.toggle('show-site', on);
  if (on) updatePreview();
  else reader.update(active(), model.settings);
}
$('#show-site').addEventListener('click', () => showWebsite(true));
$('#show-article').addEventListener('click', () => showWebsite(false));
$('#back-editor').addEventListener('click', () => $('#article-body')?.scrollIntoView({ block: 'center' }));
for (const b of document.querySelectorAll('[data-theme]'))
  b.addEventListener('click', () => {
    for (const other of document.querySelectorAll('[data-theme]')) {
      other.classList.toggle('active', b === other);
      other.setAttribute('aria-pressed', String(b === other));
    }
    reader.theme(b.dataset.theme === 'space');
  });

function bindWritingTools() {
  const area = $('#article-body');
  if (!area) return;
  $('#article-list').addEventListener('change', (e) => selectArticle(Number(e.target.value)));
  $('#jump-article').addEventListener('click', () =>
    $(liveWriting() ? '.writing-preview' : '.site-preview').scrollIntoView({ block: 'end' }),
  );
  for (const button of document.querySelectorAll('[data-md]')) {
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', () => insertMarkdown(button.dataset.md));
  }
  area.addEventListener('scroll', () => reader.syncScroll(area));
  area.addEventListener('keydown', (e) => {
    if (e.isComposing || e.altKey || e.shiftKey) return;
    if (!e.ctrlKey && !e.metaKey) {
      if (e.key === 'Enter' && area.selectionStart === area.selectionEnd) {
        const edit = continueList(area.value, area.selectionStart);
        if (edit) {
          e.preventDefault();
          applyEdit(area, edit);
        }
      }
      return;
    }
    const command = { b: 'bold', i: 'italic', k: 'link' }[e.key.toLowerCase()];
    if (command) {
      e.preventDefault();
      insertMarkdown(command);
    }
  });
}
function applyEdit(area, edit) {
  area.focus({ preventScroll: true });
  area.setSelectionRange(edit.from, edit.to);
  // setRangeText skips the browser's undo stack. Prefer insertText while it is supported.
  if (!document.execCommand?.('insertText', false, edit.insert)) {
    area.setRangeText(edit.insert, edit.from, edit.to, 'end');
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
  area.setSelectionRange(edit.start, edit.end);
}
function insertMarkdown(command) {
  const area = $('#article-body');
  const start = area.selectionStart,
    end = area.selectionEnd;
  if (command !== 'link' && command !== 'block')
    return applyEdit(area, formatEdit(area.value, start, end, command));
  const dialog = $('#format-dialog'),
    form = $('#format-form');
  const link = command === 'link';
  $('#format-title').textContent = link ? '插入链接' : '插入代码块';
  const languages = [
    'text',
    'js',
    'ts',
    'python',
    'java',
    'kotlin',
    'html',
    'css',
    'json',
    'sql',
    'bash',
    'c',
    'cpp',
    'go',
    'rust',
    'yaml',
    'markdown',
  ];
  const selected = area.value.slice(start, end);
  $('#format-fields').innerHTML = link
    ? '<label class="field full"><span>链接文字</span><input name="label" required value="' +
      esc(selected) +
      '"></label>' +
      '<label class="field full"><span>链接地址</span><input name="url" required placeholder="https://、mailto: 或 #标题"></label>'
    : '<label class="field full"><span>代码语言</span><select name="language">' +
      languages
        .map((lang) => '<option value="' + lang + '">' + (lang === 'text' ? '纯文本' : lang) + '</option>')
        .join('') +
      '</select></label>';
  $('#format-error').textContent = '';
  form.onsubmit = (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const option = link ? values : values.language;
    let edit;
    try {
      edit = formatEdit(area.value, start, end, command, option);
    } catch (error) {
      $('#format-error').textContent = error.message;
      return;
    }
    dialog.close();
    applyEdit(area, edit);
  };
  dialog.showModal();
  form.elements.namedItem(link ? (selected ? 'url' : 'label') : 'language').focus();
}
for (const b of document.querySelectorAll('#format-form button[type="button"]'))
  b.addEventListener('click', () => $('#format-dialog').close());

function goSection() {
  if (!previewURL) return;
  const hash = {
    profile: '',
    expertise: 'expertise',
    projects: 'projects',
    growth: 'growth',
    writing: 'writing',
    contact: 'contact',
    settings: '',
  }[section];
  $('#preview-frame').src = previewURL + '?studio=' + revision + '#' + hash;
}
function fitPreview() {
  const stage = $('#preview-stage'),
    frame = $('#preview-frame');
  if (!stage.clientWidth) return;
  const width = stage.classList.contains('mobile') ? 375 : 1220;
  const scale = Math.max(0.01, Math.min(1, stage.clientWidth / width));
  frame.style.width = width + 'px';
  frame.style.height = Math.round(stage.clientHeight / scale) + 'px';
  frame.style.transform = 'scale(' + scale + ')';
  frame.style.left = Math.max(0, (stage.clientWidth - width * scale) / 2) + 'px';
}
new ResizeObserver(fitPreview).observe($('#preview-stage'));
let previewURL = '';
async function updatePreview() {
  if (!model) return;
  if (loadingPreview) {
    previewAgain = true;
    return;
  }
  loadingPreview = true;
  previewAgain = false;
  const started = revision;
  $('#preview-state').textContent = '正在编译预览';
  if (!previewURL) $('#preview-stage .preview-loading').classList.remove('hidden');
  try {
    const res = await api('preview', model);
    previewURL = res.url;
    const frame = $('#preview-frame');
    frame.onload = () => $('#preview-stage .preview-loading').classList.add('hidden');
    fitPreview();
    const anchor = {
      profile: '',
      expertise: 'expertise',
      projects: 'projects',
      growth: 'growth',
      writing: 'writing',
      contact: 'contact',
      settings: '',
    }[section];
    frame.src = previewURL + '?studio=' + started + '#' + anchor;
    $('#preview-state').textContent = '最新内容 · 未保存也可预览';
  } catch (e) {
    $('#preview-state').textContent = e.message;
    $('#preview-stage .preview-loading').classList.add('hidden');
  } finally {
    loadingPreview = false;
    if (!liveWriting() && (previewAgain || revision !== started)) {
      previewAgain = false;
      clearTimeout(previewTimer);
      previewTimer = setTimeout(updatePreview, 250);
    }
  }
}
let previewAgain = false;
async function save() {
  if (saving || !dirty) return;
  saving = true;
  $('#undo-button').disabled = true;
  $('#save-button').disabled = true;
  setStatus('正在保存', 'dirty');
  clearTimeout(draftTimer);
  try {
    const rev = revision;
    await draftSaving?.catch(() => {});
    const saved = await api('save', model);
    if (revision !== rev) {
      model.revision = saved.revision;
      model.draftRevision = saved.draftRevision;
      setStatus('仍有未保存的修改', 'dirty');
      return;
    }
    activeArticle = saved.articles.find((a) => a.slug === activeArticle?.slug) || null;
    model = saved;
    dirty = false;
    setStatus('所有修改已保存', 'saved');
    renderNav();
    // Saving may reorder articles by date. Keep the live textarea and its undo history.
    if (active() && $('#article-body')?.value === active().body) {
      $('#article-list').innerHTML = articleOptions();
      $('.remove-article').dataset.index = model.articles.indexOf(active());
      if (liveWriting()) reader.update(active(), model.settings);
    } else renderEditor();
    toast('内容已保存到本地博客文件。');
    clearTimeout(previewTimer);
    if (!liveWriting()) updatePreview();
  } catch (e) {
    setStatus('保存未完成', 'error');
    toast(e.message, true);
  } finally {
    saving = false;
    $('#save-button').disabled = !dirty;
  }
}
function setDevice(device) {
  for (const b of document.querySelectorAll('[data-device]')) {
    const on = b.dataset.device === device;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  $('#preview-stage').classList.toggle('mobile', device === 'mobile');
  fitPreview();
}
function setModalLog(title = '检查进度') {
  $('#publish-log').hidden = false;
  $('#log-title').textContent = title;
  $('#log-status').textContent = '进行中';
  $('#log-output').textContent = '';
}
let poller;
async function pollJob(id, checking) {
  clearInterval(poller);
  const poll = async () => {
    try {
      const job = await api('job');
      if (job.id !== id) {
        clearInterval(poller);
        return;
      }
      $('#log-output').textContent = job.lines.join('');
      $('#log-output').scrollTop = $('#log-output').scrollHeight;
      if (job.done) {
        $('#publish-files').inert = false;
        $('#check-button').disabled = false;
        $('#confirm-publish').disabled = false;
        clearInterval(poller);
        $('#log-status').textContent = job.ok ? '已通过' : '未通过';
        if (job.ok && checking) {
          readyToPublish = job.result.id;
          $('#confirm-publish').hidden = false;
          $('#check-button').textContent = '重新检查';
          $('#check-button').disabled = false;
          $('#log-title').textContent = '构建与链接检查通过';
          toast('检查通过。确认文件列表后即可发布。');
        } else if (job.ok) {
          $('#publish-files').inert = true;
          $('#check-button').disabled = true;
          $('#log-title').textContent = '已推送，等待 GitHub Actions 部署';
          $('#log-status').textContent = '已推送';
          $('#confirm-publish').hidden = true;
          toast('已推送到 GitHub。');
          const url = job.result?.url;
          if (url?.startsWith('https://github.com/'))
            $('#publish-git').innerHTML +=
              '<br><a rel="noopener noreferrer" target="_blank" href="' +
              esc(url) +
              '">在 GitHub Actions 查看部署进度 ↗</a>';
        } else {
          $('#confirm-publish').hidden = true;
          $('#check-button').disabled = false;
          $('#log-title').textContent = checking ? '检查未通过' : '发布未完成';
          toast(job.error || '操作未完成。', true);
        }
      }
    } catch (e) {
      clearInterval(poller);
      $('#log-status').textContent = '连接中断';
      toast(e.message, true);
    }
  };
  poller = setInterval(poll, 650);
  await poll();
}
async function openPublish() {
  if (dirty) {
    await save();
    if (dirty) return;
  }
  window.publishPlan = null;
  $('#check-button').textContent = '运行检查';
  $('#publish-git').textContent = '';
  const dialog = $('#publish-dialog');
  dialog.showModal();
  $('#publish-files').innerHTML = '<div class="publish-row">正在读取工作区变更……</div>';
  $('#publish-files').inert = false;
  $('#publish-log').hidden = true;
  $('#confirm-publish').hidden = true;
  $('#check-button').disabled = false;
  readyToPublish = null;
  try {
    const p = await api('plan');
    window.publishPlan = p;
    const git = p.git || {};
    $('#publish-git').innerHTML = git.error
      ? '<strong>' + esc(git.error) + '</strong>'
      : '<strong>GitHub Pages · ' +
        esc(git.branch || '未知分支') +
        '</strong><br>远程：' +
        esc(git.url || '未设置') +
        (git.ahead?.length ? '<br>将同时推送以下本地提交<br>' + git.ahead.map(esc).join('<br>') + '' : '');
    $('#publish-files').innerHTML = p.files.length
      ? p.files
          .map(
            (f) =>
              '<label class="publish-row"><input type="checkbox" data-path="' +
              esc(f.path) +
              '" ' +
              (f.selected ? 'checked ' : '') +
              (f.required ? 'disabled data-required' : '') +
              '><code>' +
              esc(f.status) +
              '&nbsp; ' +
              esc(f.path) +
              '</code><span class="kind">' +
              esc(f.kind) +
              '</span></label>',
          )
          .join('') +
        '<label class="publish-row"><input id="all-files" type="checkbox"><span>选择全部以上文件</span></label>'
      : '<div class="empty-state"><strong>暂无待发布文件</strong>修改并保存，或推送本地已有提交。</div>';
    $('#all-files')?.addEventListener('change', (e) =>
      document
        .querySelectorAll('#publish-files input[data-path]:not([data-required])')
        .forEach((c) => (c.checked = e.target.checked)),
    );
  } catch (e) {
    $('#publish-files').innerHTML =
      '<div class="empty-state"><strong>无法读取 Git 工作区</strong>' + esc(e.message) + '</div>';
  }
}
function selectedPaths() {
  return [...document.querySelectorAll('#publish-files input[data-path]:checked')].map((x) => x.dataset.path);
}
async function checkPublish() {
  const paths = selectedPaths();
  if (!paths.length && !window.publishPlan?.git?.ahead?.length) {
    toast('请选择要提交的文件。', true);
    return;
  }
  $('#check-button').disabled = true;
  $('#confirm-publish').hidden = true;
  readyToPublish = null;
  setModalLog();
  $('#publish-log').scrollIntoView({ block: 'nearest' });
  $('#publish-files').inert = true;
  try {
    const r = await api('check', { paths, revision: window.publishPlan.revision });
    pollJob(r.id, true);
  } catch (e) {
    $('#publish-files').inert = false;
    $('#check-button').disabled = false;
    $('#log-status').textContent = '未通过';
    $('#log-output').textContent = e.message;
    toast(e.message, true);
  }
}
async function confirmPublish() {
  if (!readyToPublish) return;
  const paths = selectedPaths();
  if (!paths.length && !window.publishPlan?.git?.ahead?.length) return;
  const ahead = window.publishPlan.git.ahead.length;
  if (
    !confirm(
      '确认推送到 main 分支并触发网站部署？' +
        (paths.length ? '将提交所选 ' + paths.length + ' 个文件。' : '') +
        (ahead ? '包含已有的 ' + ahead + ' 个本地提交。' : ''),
    )
  )
    return;
  $('#confirm-publish').disabled = true;
  $('#check-button').disabled = true;
  $('#publish-files').inert = true;
  setModalLog('推送进度');
  const id = readyToPublish;
  readyToPublish = null;
  try {
    const r = await api('publish', { id, message: $('#commit-message').value });
    pollJob(r.id, false);
  } catch (e) {
    $('#publish-files').inert = false;
    $('#confirm-publish').hidden = true;
    $('#check-button').disabled = false;
    $('#log-status').textContent = '未完成';
    $('#log-output').textContent = e.message;
    toast(e.message, true);
  }
}
async function showHistory() {
  try {
    const entries = await api('history');
    $('#history-list').innerHTML = entries.length
      ? entries
          .map(
            (x) =>
              '<div class="publish-row">' +
              esc(new Date(x.started).toLocaleString()) +
              ' · ' +
              (x.ok
                ? '已推送 <code>' + esc(x.result?.commit || '') + '</code>'
                : esc(x.error || '发布失败')) +
              '</div>',
          )
          .join('')
      : '暂无发布记录。';
    $('#history-dialog').showModal();
  } catch (e) {
    toast(e.message, true);
  }
}
async function initialize() {
  if (!token) {
    document.body.innerHTML =
      '<main style="max-width:520px;margin:15vh auto;padding:30px;font:15px/1.8 system-ui;color:#334238"><h1 style="font:500 28px Georgia">Kerry Studio</h1><p>请从启动博客管理.cmd打开应用。启动终端会显示本次访问地址。</p></main>';
    return;
  }
  try {
    model = await api('data');
    $('#save-button').disabled = true;
    renderNav();
    renderEditor();
    setStatus('所有修改已保存', 'saved');
    $('#preview-frame').addEventListener('load', () =>
      $('#preview-stage .preview-loading').classList.add('hidden'),
    );
    await updatePreview();
  } catch (e) {
    setStatus('连接失败', 'error');
    toast(e.message, true);
  }
}
$('#editor').addEventListener('click', (e) => {
  if (e.target.closest('[data-action="new-article"]')) createArticle();
});
$('#undo-button').addEventListener('click', async () => {
  if (saving || !dirty || !confirm('放弃未保存的编辑，重新读取本地内容？已暂存的草稿会保留。')) return;
  clearTimeout(draftTimer);
  clearTimeout(previewTimer);
  await draftSaving?.catch(() => {});
  try {
    model = await api('data');
    dirty = false;
    revision++;
    activeArticle = null;
    avatarSource?.close();
    avatarSource = null;
    zoomValue = 100;
    panX = panY = 0.5;
    $('#save-button').disabled = true;
    renderNav();
    renderEditor();
    setStatus('已重新读取本地内容');
    updatePreview();
  } catch (e) {
    toast(e.message, true);
  }
});
$('#save-button').addEventListener('click', save);
$('#preview-button').addEventListener('click', () =>
  liveWriting() ? reader.update(active(), model.settings) : updatePreview(),
);
$('#open-preview').addEventListener('click', () => {
  if (previewURL) window.open(previewURL, '_blank', 'noopener,noreferrer');
  else toast('实时预览正在准备。');
});
document
  .querySelectorAll('[data-device]')
  .forEach((b) => b.addEventListener('click', () => setDevice(b.dataset.device)));
$('#publish-button').addEventListener('click', openPublish);
$('#check-button').addEventListener('click', checkPublish);
$('#confirm-publish').addEventListener('click', confirmPublish);
$('#publish-files').addEventListener('change', () => {
  readyToPublish = null;
  $('#confirm-publish').hidden = true;
  $('#check-button').disabled = false;
});
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
  }
});
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    if (document.querySelector('dialog[open]')) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    save();
  }
});
$('#publish-dialog').addEventListener('close', () => {
  clearInterval(poller);
  $('#confirm-publish').disabled = false;
});
initialize();
