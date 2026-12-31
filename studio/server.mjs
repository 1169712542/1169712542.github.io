import http from 'node:http';
import { readFile, cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  loadData,
  saveData,
  saveDrafts,
  local,
  requireThat,
  changes,
  write,
  read,
  IMAGE,
} from './content.mjs';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import config from '../astro.config.mjs';
import { Publisher, plan } from './publish.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1',
  token = randomUUID(),
  publisher = new Publisher(root);
let temp, markdown;
process.env.ASTRO_TELEMETRY_DISABLED = '1';
const assets = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/markdown.mjs': ['markdown.mjs', 'text/javascript'],
  '/article-preview.mjs': ['article-preview.mjs', 'text/javascript'],
  '/app.css': ['app.css', 'text/css'],
};
let preview, origin;
function reply(res, status, value, type = 'application/json') {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
  res.writeHead(status, {
    'content-type': type + '; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'content-security-policy':
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src http://127.0.0.1:*; base-uri 'none'; form-action 'none'",
    'content-length': bytes.length,
  });
  res.end(bytes);
}
async function body(req) {
  requireThat(req.headers['content-type']?.startsWith('application/json'), '需要 JSON 数据');
  let n = 0;
  const chunks = [];
  for await (const c of req) {
    n += c.length;
    requireThat(n <= 12 * 1024 * 1024, '上传内容过大');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}
// Only copy website inputs, never Git data, drafts, or the management application.
async function startPreview() {
  if (preview) return;
  const folder = join(root, '.studio-local');
  await mkdir(folder, { recursive: true });
  temp = await mkdtemp(join(folder, 'preview-'));
  for (const file of ['src', 'public', 'astro.config.mjs', 'package.json', 'tsconfig.json'])
    await cp(join(root, file), join(temp, file), { recursive: true });
  await write(join(temp, IMAGE), await read(join(root, IMAGE)));
  const { dev } = await import('astro');
  preview = await dev({
    root: temp,
    server: { host, port: 4391 },
    devToolbar: { enabled: false },
    logLevel: 'error',
    cacheDir: './.cache',
    vite: {
      server: {
        fs: { strict: true, allow: [temp, join(root, 'node_modules')] },
        watch: { usePolling: true, interval: 150 },
      },
    },
  });
}
async function updatePreview(model) {
  await startPreview();
  const current = await loadData(temp);
  model.revision = current.model.revision;
  if (!model.avatar) await write(join(temp, IMAGE), await read(join(root, IMAGE)));
  for (const [key, value] of changes(current, model)) await write(join(temp, key), value);
  return { url: 'http://' + host + ':' + preview.address.port + '/' };
}
let queue = Promise.resolve();
function serial(task) {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

async function routes(req, res) {
  requireThat(req.headers.host === new URL(origin).host, '请使用启动窗口提供的本机地址');
  const path = new URL(req.url, origin).pathname;
  const get = req.method === 'GET';
  if (get && Object.hasOwn(assets, path)) {
    const [file, type] = assets[path];
    return reply(res, 200, await readFile(join(root, 'studio', file)), type);
  }
  if (get && path === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (get && path === '/picture/avatar.jpg') {
    const photo = await read(join(root, IMAGE));
    return reply(
      res,
      200,
      photo || (await readFile(join(root, 'public/profile-landscape.svg'))),
      photo ? 'image/jpeg' : 'image/svg+xml',
    );
  }
  if (req.headers['x-studio-token'] !== token || (!get && req.headers.origin !== origin))
    return reply(res, 403, { error: '请从启动窗口重新打开工作台' });
  if (get) {
    if (path === '/api/data') return reply(res, 200, (await loadData(root)).model);
    if (path === '/api/plan') return reply(res, 200, await plan(root));
    if (path === '/api/history') return reply(res, 200, await local(root, 'history', []));
    if (path === '/api/markdown-style') {
      const styles = await Promise.all(
        ['prose.css', 'space-reader.css'].map((file) => readFile(join(root, 'src/styles', file), 'utf8')),
      );
      return reply(res, 200, { css: styles.join('\n') });
    }
    if (path === '/api/job') {
      const job = publisher.job;
      const { promise, ...info } = job || {};
      return reply(res, 200, info);
    }
  } else if (req.method === 'POST') {
    const data = await body(req);
    const result = await serial(async () => {
      if (path === '/api/preview') return updatePreview(data);
      if (path === '/api/drafts') return saveDrafts(root, data);
      if (path === '/api/markdown') {
        markdown ??= await createMarkdownProcessor(config.markdown);
        return { html: (await markdown.render(data.text)).code };
      }
      requireThat(!publisher.job || publisher.job.done, '正在检查或发布，请稍后再试');
      if (path === '/api/save') {
        publisher.checked = null;
        return saveData(root, data);
      }
      if (path === '/api/check') {
        requireThat(Array.isArray(data.paths) && data.paths.length < 200, '发布文件列表无效');
        return { id: publisher.check(data.paths, data.revision) };
      }
      if (path === '/api/publish') {
        requireThat(typeof data.message === 'string' && data.message.length <= 150, '提交说明最多 150 字');
        return { id: publisher.publish(data.id, data.message) };
      }
      throw Error('无效操作');
    });
    return reply(res, 200, result);
  }
  reply(res, 404, { error: '未找到页面' });
}

const server = http.createServer((req, res) =>
  routes(req, res).catch((e) => {
    const message = e.message || '未知错误';
    if (res.headersSent) res.destroy(e);
    else reply(res, 400, { error: message });
  }),
);
await new Promise((ok, bad) => server.listen(0, host, ok).once('error', bad));
origin = 'http://' + host + ':' + server.address().port;
const url = origin + '/#' + token;
console.log('\nKerry Studio 本地地址 ' + url + '\n关闭此窗口即可退出工作台。\n');
if (process.argv.includes('--open')) {
  const opener =
    process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(opener, [url], { windowsHide: true, detached: true, stdio: 'ignore' })
    .on('error', () => console.log('请在浏览器中打开上述地址。'))
    .unref();
}
async function shutdown() {
  server.close();
  await queue;
  if (preview) await preview.stop();
  if (temp && dirname(temp) === join(root, '.studio-local'))
    await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
