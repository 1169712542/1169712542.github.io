import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const json = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

test('expertise entries use only current, exposure, or planned status', async () => {
  const site = await json('../src/data/site.json');
  const statuses = site.expertise.map((item) => item.status);
  assert.ok(statuses.length > 0);
  assert.ok(statuses.every((status) => ['current', 'exposure', 'planned'].includes(status)));
});

test('projects can be empty and each project link is optional', async () => {
  const { projects } = await json('../src/data/site.json');
  assert.ok(Array.isArray(projects));
  assert.ok(projects.every((project) => typeof project.title === 'string' && typeof project.summary === 'string'));
  assert.ok(projects.every((project) => project.href === undefined || typeof project.href === 'string'));
});

test('growth items are explicitly planned or in progress', async () => {
  const { growth } = await json('../src/data/site.json');
  assert.ok(growth.length > 0);
  assert.ok(growth.every((item) => ['planned', 'in-progress'].includes(item.status)));
});

test('empty contact data contains no fabricated links', async () => {
  const { contactLinks } = await json('../src/data/site.json');
  assert.ok(Array.isArray(contactLinks));
  assert.equal(contactLinks.length, 0);
});

test('writing entry has required metadata and is exposed on the home page', async () => {
  const article = await readFile(new URL('../src/content/writing/hello-world.md', import.meta.url), 'utf8');
  const homepage = await readFile(new URL('../src/components/WritingSection.astro', import.meta.url), 'utf8');
  assert.match(article, /^---\ntitle: .+\ndescription: .+\npubDate: \d{4}-\d{2}-\d{2}\n---/);
  assert.match(homepage, /getCollection\(['"]writing['"]\)/);
  assert.match(homepage, /\/writing\//);
});

test('built pages use relative stylesheets that work from file URLs', async () => {
  const home = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const article = await readFile(new URL('../dist/writing/hello-world.html', import.meta.url), 'utf8');
  assert.match(home, /href="\.\/_astro\/[^"]+\.css"/);
  assert.match(article, /href="\.\.\/_astro\/[^"]+\.css"/);
});
