import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir, rename, unlink, lstat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';

export const SITE = 'src/data/site.json',
  SETTINGS = 'src/data/settings.json';
export const IMAGE = 'picture/avatar.jpg',
  NOTES = 'src/content/writing/';
export const LOCAL = '.studio-local/';
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const json = (value) => JSON.stringify(value, null, 2) + '\n';
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}
export async function read(path) {
  try {
    requireThat(!(await lstat(path)).isSymbolicLink(), '工作台不读写符号链接');
    return await readFile(path);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return null;
  }
}
export async function local(root, key, fallback) {
  const bytes = await read(join(root, LOCAL, key + '.json'));
  return bytes ? JSON.parse(bytes) : fallback;
}
export async function write(path, bytes) {
  const before = await read(path);
  if (bytes === null) {
    if (before) await unlink(path);
    return;
  }
  if (before?.equals(Buffer.from(bytes))) return;
  await mkdir(dirname(path), { recursive: true });
  const tmp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, bytes, { flag: 'wx' });
    await rename(tmp, path);
  } finally {
    await unlink(tmp).catch(() => {});
  }
}
export const putLocal = (root, key, value) => write(join(root, LOCAL, key + '.json'), json(value));
export const validSlug = (slug) =>
  typeof slug === 'string' &&
  /^[a-z0-9][a-z0-9-]{0,79}$/.test(slug) &&
  !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(slug);
export function parseNote(slug, source) {
  const { frontmatter: f, content } = parseFrontmatter(source.replace(/\r\n/g, '\n'));
  const date = new Date(f.pubDate);
  return {
    slug,
    title: f.title || '',
    description: f.description || '',
    pubDate: Number.isNaN(+date) ? '' : date.toISOString().slice(0, 10),
    body: content.replace(/^\n{1,2}/, '').replace(/\n$/, ''),
    draft: false,
  };
}
export function noteText(a) {
  return [
    '---',
    'title: ' + JSON.stringify(a.title),
    'description: ' + JSON.stringify(a.description),
    'pubDate: ' + a.pubDate,
    '---',
    '',
    a.body,
    '',
  ].join('\n');
}

export async function loadData(root) {
  const files = new Map();
  const load = async (key) => {
    const bytes = await read(join(root, key));
    files.set(key, bytes);
    return bytes;
  };
  const site = JSON.parse(await load(SITE)),
    settings = JSON.parse(await load(SETTINGS));
  const picture = await load(IMAGE);
  const articles = [];
  const names = await readdir(join(root, NOTES), { withFileTypes: true }).catch((e) => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  for (const file of names) {
    if (!file.name.endsWith('.md') || !file.isFile()) continue;
    const slug = file.name.slice(0, -3);
    requireThat(validSlug(slug), '文章文件名需使用小写英文、数字或连字符：' + file.name);
    articles.push(parseNote(slug, (await load(NOTES + file.name)).toString()));
  }
  articles.sort((a, b) => b.pubDate.localeCompare(a.pubDate) || a.slug.localeCompare(b.slug));
  const revision = digest(json([...files].map(([k, b]) => [k, b ? digest(b) : null]).sort()));
  const drafts = await local(root, 'drafts', []);
  const model = {
    site,
    settings,
    articles: [...articles, ...drafts],
    revision,
    draftRevision: digest(json(drafts)),
    avatar: null,
    hasAvatar: !!picture,
  };
  return { files, model };
}

const required = (field, label) => requireThat(typeof field === 'string' && field.trim(), label + '不能为空');
const url = (value, label, mail = false) => {
  if (!value) return;
  let u;
  try {
    u = new URL(value);
  } catch {}
  requireThat(
    u &&
      (['https:', 'http:'].includes(u.protocol) ||
        (mail && u.protocol === 'mailto:' && /^[^@\s]+@[^@\s]+$/.test(u.pathname))),
    label + '格式不正确，请填写完整链接',
  );
};
export function validate(model) {
  const { site: s, settings: t, articles } = model;
  for (const [k, label] of Object.entries({ headline: '首页主标题', focus: '首页副标题', intro: '个人简介' }))
    required(s.profile[k], label);
  required(s.education, '教育背景');
  for (const [key, label] of Object.entries({
    title: '网站标题',
    brand: '主页名称',
    expertiseTitle: '专业能力标题',
    projectsTitle: '项目标题',
    growthTitle: '成长标题',
    writingNav: '写作导航',
    contactNav: '联系导航',
    writingTitle: '写作标题',
    contactTitle: '联系标题',
  })) {
    required(t[key], label);
    if (['expertiseTitle', 'projectsTitle', 'growthTitle', 'writingNav', 'contactNav'].includes(key))
      requireThat([...t[key]].length <= 5, label + '最多 5 个字，以适配宇宙模式');
  }
  requireThat(
    typeof t.cosmicEnabled === 'boolean' &&
      [t.orbitSpeed, t.globeSpeed].every((n) => Number.isFinite(n) && n >= 0 && n <= 30),
    '自转速度应在 0 到 30 之间',
  );
  for (const [i, row] of s.expertise.entries()) {
    const l = '专业能力第 ' + (i + 1) + ' 项';
    required(row.category, l + '分类');
    required(row.label, l + '名称');
    required(row.description, l + '描述');
    requireThat(['current', 'exposure', 'planned'].includes(row.status), l + '状态无效');
  }
  for (const [i, row] of s.projects.entries()) {
    const l = '项目第 ' + (i + 1) + ' 项';
    required(row.title, l + '名称');
    required(row.summary, l + '摘要');
    url(row.href, l + '链接');
    requireThat(
      !row.stack || (Array.isArray(row.stack) && row.stack.every((x) => typeof x === 'string')),
      l + '技术栈无效',
    );
  }
  for (const [i, row] of s.growth.entries()) {
    required(row.label, '成长计划 ' + (i + 1) + ' 名称');
    required(row.detail, '成长计划 ' + (i + 1) + ' 说明');
    requireThat(['planned', 'in-progress', 'completed'].includes(row.status), '成长计划状态无效');
  }
  for (const [i, row] of s.contactLinks.entries()) {
    const l = '联系方式第 ' + (i + 1) + ' 项';
    required(row.label, l + '平台名');
    url(row.href, l + '链接', true);
    if (row.handle && /邮箱|email/i.test(row.label))
      requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.handle), l + '邮箱格式不正确');
  }
  const slugs = new Set();
  for (const a of articles) {
    requireThat(validSlug(a.slug) && !slugs.has(a.slug), '文章地址重复或无效，请使用小写英文、数字和连字符');
    slugs.add(a.slug);
    requireThat(typeof a.body === 'string' && typeof a.draft === 'boolean', '文章格式错误');
    if (a.draft) continue;
    required(a.title, '公开文章标题');
    required(a.description, '《' + a.title + '》摘要');
    const d = new Date(a.pubDate);
    requireThat(!isNaN(+d) && d.toISOString().slice(0, 10) === a.pubDate, '《' + a.title + '》日期错误');
  }
}
export function portrait(data) {
  requireThat(typeof data === 'string' && data.startsWith('data:image/jpeg;base64,'), '头像必须是 JPG 图片');
  const bytes = Buffer.from(data.split(',')[1], 'base64');
  requireThat(
    bytes.length < 5 * 1024 * 1024 &&
      bytes.length > 100 &&
      bytes.readUInt16BE(0) === 0xffd8 &&
      bytes.readUInt16BE(bytes.length - 2) === 0xffd9,
    '头像文件损坏或超过 5 MB',
  );
  return bytes;
}

// Compute a minimal write set. Unedited Markdown retains its original frontmatter and formatting.
export function changes(current, model) {
  requireThat(model.revision === current.model.revision, '文件已在其他窗口修改，请刷新并重新核对');
  validate(model);
  const files = new Map();
  if (!same(current.model.site, model.site)) files.set(SITE, json(model.site));
  if (!same(current.model.settings, model.settings)) files.set(SETTINGS, json(model.settings));
  if (model.avatar) files.set(IMAGE, portrait(model.avatar));
  const before = new Map(current.model.articles.filter((a) => !a.draft).map((a) => [a.slug, a]));
  for (const a of model.articles.filter((a) => !a.draft)) {
    if (!same(a, before.get(a.slug))) files.set(NOTES + a.slug + '.md', noteText(a));
    before.delete(a.slug);
  }
  for (const slug of before.keys()) files.set(NOTES + slug + '.md', null);
  return files;
}
function ensureFreshDrafts(current, model) {
  requireThat(model.draftRevision === current.model.draftRevision, '另一窗口已修改草稿，请刷新并重新核对');
}

// Autosave may add or update drafts. Only an explicit save can remove a draft
// or turn a public article into a private one.
export async function saveDrafts(root, model) {
  const current = await loadData(root);
  ensureFreshDrafts(current, model);
  requireThat(model.revision === current.model.revision, '文章已更新，请先刷新页面');
  const publicNotes = current.model.articles.filter((a) => !a.draft);
  const drafts = new Map(current.model.articles.filter((a) => a.draft).map((a) => [a.draftId || a.slug, a]));
  for (const a of model.articles) {
    if (!a.draft || publicNotes.some((p) => p.slug === a.slug)) continue;
    drafts.set(a.draftId || a.slug, a);
  }
  const saved = [...drafts.values()];
  validate({ ...current.model, articles: [...publicNotes, ...saved] });
  await putLocal(root, 'drafts', saved);
  return { draftRevision: digest(json(saved)) };
}
export async function saveData(root, model) {
  const current = await loadData(root);
  ensureFreshDrafts(current, model);
  const patch = changes(current, model);
  const pending = await local(root, 'pending', {});
  for (const [key, bytes] of patch) {
    await write(join(root, key), bytes);
    pending[key] = bytes === null ? null : digest(bytes);
  }
  await putLocal(root, 'pending', pending);
  await putLocal(
    root,
    'drafts',
    model.articles.filter((a) => a.draft),
  );
  return (await loadData(root)).model;
}
