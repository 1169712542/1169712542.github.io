import { avatarPath, identity, publicContacts } from '../src/data/profile.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const json = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

test('expertise entries use only current, exposure, or planned status', async () => {
  const site = await json('../src/data/site.json');
  const statuses = site.expertise.map((item) => item.status);
  assert.ok(Array.isArray(site.expertise));
  assert.ok(statuses.every((status) => ['current', 'exposure', 'planned'].includes(status)));
});

test('projects can be empty and each project link is optional', async () => {
  const { projects } = await json('../src/data/site.json');
  assert.ok(Array.isArray(projects));
  assert.ok(
    projects.every((project) => typeof project.title === 'string' && typeof project.summary === 'string'),
  );
  assert.ok(projects.every((project) => project.href === undefined || typeof project.href === 'string'));
});

test('growth items have a valid progress status', async () => {
  const { growth } = await json('../src/data/site.json');
  assert.ok(Array.isArray(growth));
  assert.ok(growth.every((item) => ['planned', 'in-progress', 'completed'].includes(item.status)));
});

test('empty rows stay private and handles can be shown without a link', () => {
  assert.deepEqual(publicContacts([{ label: 'GitHub', handle: ' ', href: '' }]), []);
  assert.deepEqual(publicContacts([{ label: '平台', handle: ' 账号 ' }]), [
    { label: '平台', handle: '账号', href: '' },
  ]);
  assert.deepEqual(publicContacts([{ label: '平台', href: 'javascript:void(0)' }]), []);
  const links = [
    { label: '主页', href: 'https://example.org/' },
    { label: '邮件', href: 'mailto:me@example.org' },
  ];
  assert.deepEqual(
    publicContacts(links).map((item) => item.href),
    links.map((item) => item.href),
  );
});

test('nickname can stand alone or accompany a different name', () => {
  assert.deepEqual(identity({}), { displayName: '', alias: '' });
  assert.deepEqual(identity({ nickname: '墨' }), { displayName: '墨', alias: '' });
  assert.deepEqual(identity({ name: '林', nickname: '墨' }), { displayName: '林', alias: '墨' });
  assert.equal(identity({ name: '墨', nickname: '墨' }).alias, '');
});

test('writing entry has required metadata and is exposed on the home page', async () => {
  const homepage = await readFile(new URL('../src/components/WritingSection.astro', import.meta.url), 'utf8');
  const directory = new URL('../src/content/writing/', import.meta.url);
  for (const name of (
    await readdir(directory).catch((err) => {
      if (err.code === 'ENOENT') return [];
      throw err;
    })
  ).filter((f) => f.endsWith('.md'))) {
    const text = await readFile(new URL(name, directory), 'utf8');
    for (const key of ['title', 'description', 'pubDate'])
      assert.match(text, new RegExp('^' + key + ': .+', 'm'));
  }
  assert.match(homepage, /getCollection\(['"]writing['"]\)/);
  assert.match(homepage, /\/writing\//);
});

test('built pages use relative stylesheets that work from file URLs', async () => {
  const home = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');

  assert.match(home, /href="\.\/_astro\/[^"]+\.css"/);
  const dir = new URL('../dist/writing/', import.meta.url);
  for (const name of await readdir(dir).catch((err) => {
    if (err.code === 'ENOENT') return [];
    throw err;
  })) {
    if (name.endsWith('.html'))
      assert.match(await readFile(new URL(name, dir), 'utf8'), /href="\.\.\/_astro\/[^"]+\.css"/);
  }
});

test('avatar paths are local and missing images have a fallback', () => {
  assert.equal(avatarPath(), './profile-landscape.svg');
  assert.equal(avatarPath('../private.png'), './profile-landscape.svg');
  assert.equal(avatarPath('missing-picture-for-test.jpg'), './profile-landscape.svg');
});

test('built home uses the designated portrait with a portable URL', async () => {
  const source = new URL('../picture/avatar.jpg', import.meta.url);
  const home = new URL('../dist/index.html', import.meta.url);
  const html = await readFile(home, 'utf8');
  const src = html.match(/<aside\b[^>]*class="identity"[^>]*>[\s\S]*?<img\b[^>]*src="([^"]+)"/)?.[1];
  assert.ok(src, 'missing profile image');
  let original;
  try {
    original = await readFile(source);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const { profile } = await json('../src/data/site.json');
    assert.equal(src, avatarPath(profile.avatar));
    return;
  }
  assert.match(src, /^(?:\.\/_astro\/avatar\.[\w-]+\.jpg|data:image\/jpeg;base64,)/);
  const image = src.startsWith('data:')
    ? Buffer.from(src.split(',')[1], 'base64')
    : await readFile(new URL(src, home));
  assert.deepEqual(image, original);
});
