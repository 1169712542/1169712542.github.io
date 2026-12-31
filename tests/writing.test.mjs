import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import config from '../astro.config.mjs';

const processor = await createMarkdownProcessor(config.markdown);
const render = async (text) => (await processor.render(text)).code;
const load = (path) => readFile(new URL('../dist/' + path, import.meta.url), 'utf8');

async function edit(text, start, end, command, option) {
  const { formatEdit } = await import('../studio/markdown.mjs');
  const e = formatEdit(text, start, end, command, option);
  return text.slice(0, e.from) + e.insert + text.slice(e.to);
}
test('Chinese emphasis works within a sentence, toggles off and preserves punctuation', async () => {
  const italic = await edit('想强调这里', 1, 3, 'italic');
  assert.match(await render(italic), /想<em>强调<\/em>这里/);
  assert.equal(await edit(italic, 2, 4, 'italic'), '想强调这里');
  assert.match(await render(await edit('想强调。这里', 1, 4, 'bold')), /<strong>强调/);
});
test('lists transform every selected line, headings align to the start of the current line', async () => {
  const list = await edit('苹果\n香蕉\n结束', 0, 6, 'bullets');
  assert.equal(list, '- 苹果\n- 香蕉\n\n结束');
  assert.match(await render(list), /<\/ul>\s*<p>结束<\/p>/);
  assert.match(await render(await edit('引文\n后记', 0, 2, 'quote')), /<\/blockquote>\s*<p>后记<\/p>/);
  assert.equal(await edit('从这里开始', 2, 4, 'h2'), '## 从这里开始');
  assert.equal(await edit('## 从这里开始', 4, 4, 'h2'), '从这里开始');
  assert.equal(await edit('甲\n乙', 0, 3, 'ordered'), '1. 甲\n2. 乙');
  assert.equal(await edit('甲\n乙', 0, 3, 'quote'), '> 甲\n> 乙');
});
test('inserting blocks preserves surrounding sentences and only selects the placeholder', async () => {
  const { formatEdit } = await import('../studio/markdown.mjs');
  for (const [command, placeholder] of [
    ['table', '列名一'],
    ['block', '输入代码'],
    ['rule', ''],
  ]) {
    const text = '写一整句话。\n下一段';
    const e = formatEdit(text, 2, 2, command);
    const value = text.slice(0, e.from) + e.insert + text.slice(e.to);
    assert.ok(value.startsWith('写一整句话。\n\n'));
    assert.ok(value.endsWith('\n\n下一段'));
    assert.equal(value.slice(e.start, e.end), placeholder);
  }
  assert.ok((await edit('这一段要保留', 0, 6, 'table')).startsWith('这一段要保留'));
});
test('editing tasks, numbered lists, inline code and links preserves valid Markdown', async () => {
  const task = await edit('读书\n写作', 0, 5, 'task');
  assert.equal((await render(task)).match(/type="checkbox"/g).length, 2);
  assert.equal(await edit(task, 0, task.length, 'task'), '读书\n写作');
  const ordered = await edit('买菜\n做饭\n结尾', 0, 5, 'ordered');
  assert.match(await render(ordered), /<\/ol>\s*<p>结尾<\/p>/);
  const inline = await edit('a`b', 0, 3, 'inline');
  assert.match(await render(inline), /<code>a`b<\/code>/);
  await assert.rejects(edit('', 0, 0, 'link', { label: '文字', url: '无效地址' }), /有效/);
});
test('a fenced code block keeps embedded backticks, links support parentheses, and tables render', async () => {
  const code = await edit('a\n```\nb', 0, 7, 'block', 'js');
  const html = await render(code);
  assert.match(html, /data-language="js"/);
  assert.equal(html.match(/<pre/g).length, 1);
  assert.match(
    await render(await edit('标题', 0, 2, 'link', { label: '标题', url: 'https://example.org/a(b)' })),
    /<a href="https:\/\/example.org\/a\(b\)">标题<\/a>/,
  );
  assert.match(await render(await edit('', 0, 0, 'table')), /<table>/);
});

test('regular line breaks remain visible in prose without modifying code blocks', async () => {
  const html = await render('第一行\n第二行\n\n~~~text\none\ntwo\n~~~');
  assert.match(html, /第一行<br\s*\/?>\s*第二行/);
  assert.doesNotMatch(html.split('<pre')[1], /<br/);
});
test('Enter continues lists, resets tasks, ends an empty item and leaves fenced code alone', async () => {
  const { continueList } = await import('../studio/markdown.mjs');
  const enter = (text) => {
    const edit = continueList(text, text.length);
    if (!edit) return null;
    assert.equal(edit.start, edit.end);
    assert.equal(edit.start, edit.from + edit.insert.length);
    return text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  };
  assert.equal(enter('9. 练习'), '9. 练习\n10. ');
  assert.equal(enter('  - [x] 完成'), '  - [x] 完成\n  - [ ] ');
  assert.equal(enter('- 买菜\n- '), '- 买菜\n\n');
  assert.equal(enter('一行普通正文'), null);
  assert.equal(enter('~~~text\n- 示例'), null);
});
test('the satellite opens a dedicated page with the same article and a way back to writing', async () => {
  const settings = JSON.parse(await readFile(new URL('../src/data/settings.json', import.meta.url), 'utf8'));
  if (!settings.cosmicEnabled) return;
  const home = await load('index.html');
  const names = await readdir(new URL('../src/content/writing/', import.meta.url)).catch((e) => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  for (const name of names.filter((s) => s.endsWith('.md'))) {
    const file = name.slice(0, -3) + '.html';
    assert.ok(home.includes('./writing/' + file), 'missing ground link');
    assert.ok(home.includes('./space/' + file), 'missing space link');
    const ground = await load('writing/' + file),
      space = await load('space/' + file);
    assert.ok(space.includes('../index.html#space-writing'));
    const content = (s) => s.match(/<article\b[^>]*class="prose"[^>]*>([\s\S]*?)<\/article>/)?.[1];
    assert.notEqual(content(ground), undefined);
    assert.equal(content(space), content(ground));
  }
});
