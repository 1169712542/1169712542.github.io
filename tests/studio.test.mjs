import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, writeFile, readFile, mkdir, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SITE,
  SETTINGS,
  IMAGE,
  NOTES,
  loadData,
  changes,
  validate,
  saveData,
  saveDrafts,
  local,
  digest,
  portrait,
} from '../studio/content.mjs';
import { allowed, Publisher, verifyFiles } from '../studio/publish.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const note = '---\r\ntitle: 测试\r\ndescription: 原始格式\r\npubDate: 2026-09-19\r\n---\r\n\r\n正文\r\n';
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const path of [SITE, SETTINGS]) await cp(join(root, path), join(dir, path));
  await mkdir(join(dir, NOTES), { recursive: true });
  await writeFile(join(dir, NOTES, 'first.md'), note);
  return dir;
}

test('saving a profile preserves unedited Markdown and records only changed files', async (t) => {
  const dir = await fixture(t),
    original = await loadData(dir);
  assert.deepEqual([...changes(original, original.model)], []);
  const m = structuredClone(original.model);
  m.site.profile.nickname = '线上名片';
  const saved = await saveData(dir, m);
  assert.notEqual(saved.revision, m.revision);
  assert.equal(saved.site.profile.nickname, '线上名片');
  assert.equal(await readFile(join(dir, NOTES, 'first.md'), 'utf8'), note);
  assert.deepEqual(await local(dir, 'pending', {}), { [SITE]: digest(await readFile(join(dir, SITE))) });
  await assert.rejects(saveData(dir, m), /其他窗口/);
});

test('draft autosave retains other drafts until explicit save and never exposes them to Astro', async (t) => {
  const dir = await fixture(t);
  const { model } = await loadData(dir);
  const first = { ...model.articles[0], draft: true, slug: 'one', draftId: 'a', title: '', body: '草稿内容' };
  const second = { ...first, slug: 'two', draftId: 'b' };
  model.articles.push(first, second);
  const stale = structuredClone(model);
  Object.assign(model, await saveDrafts(dir, model));
  await assert.rejects(saveDrafts(dir, stale), /另一窗口/);
  assert.deepEqual(await readdir(join(dir, NOTES)), ['first.md']);
  first.slug = 'revised';
  second.draft = false;
  second.title = '中文 "标题" # 1';
  Object.assign(model, await saveDrafts(dir, model));
  assert.deepEqual(
    (await local(dir, 'drafts')).map((a) => a.slug),
    ['revised', 'two'],
  );
  const saved = await saveData(dir, model);
  assert.deepEqual(
    (await local(dir, 'drafts')).map((a) => a.slug),
    ['revised'],
  );
  assert.equal(saved.articles.find((a) => a.slug === 'two').title, second.title);
  assert.equal(saved.articles.find((a) => a.slug === 'two').body, second.body);
  assert.deepEqual(Object.keys(await local(dir, 'pending')), [NOTES + 'two.md']);
});

test('public articles can be renamed and unpublished without creating a public draft', async (t) => {
  const dir = await fixture(t);
  let { model } = await loadData(dir);
  model.articles[0].slug = 'new-address';
  model = await saveData(dir, model);
  assert.deepEqual(await readdir(join(dir, NOTES)), ['new-address.md']);
  model.articles[0].draft = true;
  Object.assign(model, await saveDrafts(dir, model));
  assert.deepEqual(await readdir(join(dir, NOTES)), ['new-address.md']);
  model = await saveData(dir, model);
  assert.equal(model.articles[0].body, '正文');
  assert.deepEqual(await readdir(join(dir, NOTES)), []);
  assert.equal((await local(dir, 'pending'))[NOTES + 'new-address.md'], null);
});

test('invalid input is caught before writing and optional lists may be empty', async (t) => {
  const dir = await fixture(t),
    { model } = await loadData(dir);
  model.site.expertise = [];
  model.site.projects = [];
  model.site.growth = [];
  model.site.contactLinks = [];
  assert.doesNotThrow(() => validate(model));
  for (const slug of ['../bad', 'a/b', 'UPPER', 'con', '', 'a.md']) {
    const copy = structuredClone(model);
    copy.articles[0].slug = slug;
    await assert.rejects(saveData(dir, copy), /地址/);
  }
  const duplicate = structuredClone(model);
  duplicate.articles.push({ ...duplicate.articles[0], draft: true });
  assert.throws(() => validate(duplicate), /重复/);
  model.site.contactLinks = [{ label: '主页', href: 'javascript:void(0)' }];
  await assert.rejects(saveData(dir, model), /链接/);
  model.site.contactLinks = [];
  model.settings.globeSpeed = 31;
  assert.throws(() => validate(model), /速度/);
  assert.equal((await loadData(dir)).model.revision, model.revision);
  assert.throws(() => portrait('data:image/jpeg;base64,AAAA'), /损坏/);
});

test('only site content and required initial pages are eligible and publishing requires a check', async (t) => {
  const dir = await fixture(t);
  for (const file of [SITE, SETTINGS, IMAGE, NOTES + 'hello-world.md', 'src/pages/writing/[...slug].astro'])
    assert.ok(allowed(file));
  for (const file of [
    '.studio-local/drafts.json',
    'dist/index.html',
    'studio/server.mjs',
    '../file',
    'src/content/writing/../bad.md',
    'README.md',
  ])
    assert.ok(!allowed(file));
  const publisher = new Publisher(dir);
  assert.throws(() => publisher.publish('unchecked', 'not allowed'), /发布前检查/);
});

test('built links are checked locally, including relative and escaped paths', async (t) => {
  const dir = await fixture(t);
  await mkdir(join(dir, 'dist', 'writing'), { recursive: true });
  await writeFile(join(dir, 'dist', 'index.html'), '<a href="writing/demo.html#top">note</a>');
  await writeFile(
    join(dir, 'dist', 'writing', 'demo.html'),
    '<a href="../index.html">home</a><a href="https://example.invalid/">external</a><img src="../a%20b.jpg">',
  );
  await assert.rejects(verifyFiles(dir), /无效链接/);
  await writeFile(join(dir, 'dist', 'a b.jpg'), 'example');
  assert.equal(await verifyFiles(dir), true);
});
