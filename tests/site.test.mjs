import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('home navigation links to every required section', async () => {
  const paths = [
    '../src/pages/index.astro',
    '../src/components/ProfileIntro.astro',
    '../src/components/ExpertiseSection.astro',
    '../src/components/ProjectSection.astro',
    '../src/components/GrowthSection.astro',
    '../src/components/WritingSection.astro',
    '../src/components/ContactSection.astro',
  ];
  const source = (await Promise.all(paths.map((path) => readFile(new URL(path, import.meta.url), 'utf8')))).join('\n');
  const sections = ['profile', 'expertise', 'projects', 'growth', 'writing', 'contact'];

  for (const id of sections) {
    assert.match(source, new RegExp(`href=["']#${id}["']`), `navigation should link to #${id}`);
    assert.match(source, new RegExp(`id=["']${id}["']`), `home should contain #${id}`);
  }
});
