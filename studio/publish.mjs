import { spawn } from 'node:child_process';
import { readdir, stat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const execute = promisify(execFile);
import {
  digest,
  read,
  local,
  putLocal,
  requireThat,
  write,
  loadData,
  validate,
  SETTINGS,
} from './content.mjs';

const support = new Set([
  'src/pages/index.astro',
  'src/pages/writing/[...slug].astro',
  'src/layouts/SiteLayout.astro',
  ...[
    'ContactSection',
    'CosmicOverlay',
    'ExpertiseSection',
    'GrowthSection',
    'ProfileIntro',
    'ProjectSection',
    'WritingSection',
  ].map((s) => 'src/components/' + s + '.astro'),
]);
export const allowed = (path) =>
  ['src/data/site.json', 'src/data/settings.json', 'picture/avatar.jpg'].includes(path) ||
  /^src\/content\/writing\/[a-z0-9][a-z0-9-]*\.md$/.test(path) ||
  support.has(path);
const clean = (text) =>
  text
    .replace(/(https?:\/\/)[^\s/@]+@/g, '$1')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/g, '$1***@');

export function run(root, command, args, log = () => {}, timeout = 180000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      windowsHide: true,
      env: {
        ...process.env,
        ASTRO_TELEMETRY_DISABLED: '1',
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'Never',
      },
    });
    let out = '',
      finished = false;
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('操作超时，请检查终端或网络后重试'));
    }, timeout);
    child.stdout.on('data', (b) => {
      out += b;
      log(clean(b.toString()));
    });
    child.stderr.on('data', (b) => log(clean(b.toString())));
    child.on('error', (e) => {
      clearTimeout(timer);
      finished = true;
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (finished) return;
      code === 0
        ? resolve(out)
        : reject(new Error(command + ' 执行失败（退出码 ' + code + '），请查看下方日志'));
    });
  });
}
const git = (root, ...args) => run(root, 'git', ['-c', 'core.quotepath=false', ...args]);
export async function gitInfo(root) {
  try {
    const branch = (await git(root, 'branch', '--show-current')).trim();
    const remote =
      (await git(root, 'config', '--get', 'branch.' + branch + '.remote').catch(() => '')).trim() || 'origin';
    const remoteURL = (await git(root, 'remote', 'get-url', '--push', '--all', remote)).trim();
    if (!remoteURL || remoteURL.includes('\n')) return { error: '请为当前仓库设置唯一的推送地址。' };
    const upstream = (
      await git(root, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}').catch(() => '')
    ).trim();
    if (branch !== 'main' || upstream !== remote + '/main')
      return { error: '请切换到 main 分支，并确认已关联远程 main 分支。' };
    const ahead = (await git(root, 'log', '@{upstream}..HEAD', '--format=%h %s'))
      .trim()
      .split('\n')
      .filter(Boolean);
    return { branch, remote, url: clean(remoteURL), ahead };
  } catch {
    return { error: '未找到可用的 Git 仓库或远程地址，请在项目中完成 GitHub 关联。' };
  }
}
export async function plan(root) {
  const pending = await local(root, 'pending', {});
  const first = !(await git(root, 'ls-tree', '--name-only', 'HEAD', '--', SETTINGS)).trim();
  const raw = await git(root, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all');
  const entries = raw.split('\0'),
    files = [],
    ignored = [];
  for (let i = 0; i < entries.length; i++) {
    const line = entries[i];
    if (!line) continue;
    const code = line.slice(0, 2),
      path = line.slice(3);
    if (path.startsWith('dist/') || path.startsWith('.astro/') || path.startsWith('.studio-local/')) continue;
    if (!allowed(path)) {
      ignored.push(path);
      continue;
    }
    const bytes = await read(join(root, path)),
      hash = bytes ? digest(bytes) : null;
    if (support.has(path) && !first) {
      ignored.push(path);
      continue;
    }
    const required = first && (support.has(path) || path === SETTINGS);
    files.push({
      path,
      status: code.trim(),
      hash,
      required,
      selected: required || (Object.hasOwn(pending, path) && pending[path] === hash),
      kind: required ? '首次发布配套文件' : '内容',
    });
  }
  const info = await gitInfo(root);
  const head = (await git(root, 'rev-parse', 'HEAD')).trim();
  return { files, ignored, git: info, revision: digest(JSON.stringify([head, info, files])) };
}
export async function verifyFiles(root) {
  const base = join(root, 'dist'),
    missing = [];
  async function visit(dir) {
    for (const f of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, f.name);
      if (f.isDirectory()) {
        await visit(full);
        continue;
      }
      if (!f.name.endsWith('.html')) continue;
      const html = (await read(full)).toString();
      for (const match of html.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)) {
        const u = match[1].split(/[?#]/)[0];
        if (!u || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(u)) continue;
        const target = u.startsWith('/')
          ? join(base, decodeURIComponent(u))
          : resolve(dirname(full), decodeURIComponent(u));
        try {
          await stat(target);
        } catch {
          missing.push(f.name + ' → ' + u);
        }
      }
    }
  }
  await visit(base);
  requireThat(!missing.length, '构建产物存在无效链接\n' + missing.join('\n'));
  return true;
}
// Compile precisely HEAD plus the chosen files in an isolated working directory.
// Reading individual blobs keeps the repository's index and other local edits untouched.
async function checkCandidate(root, head, paths, log) {
  const dir = join(root, '.studio-local');
  await mkdir(dir, { recursive: true });
  const temp = await mkdtemp(join(dir, 'check-'));
  try {
    const names = (
      await git(
        root,
        'ls-tree',
        '-r',
        '--name-only',
        '-z',
        head,
        '--',
        'src',
        'public',
        'picture/avatar.jpg',
        'package.json',
        'astro.config.mjs',
        'tsconfig.json',
        'scripts',
      )
    )
      .split('\0')
      .filter(Boolean);
    for (const name of new Set([...names, ...paths])) {
      const bytes = paths.includes(name)
        ? await read(join(root, name))
        : (
            await execute('git', ['show', head + ':' + name], {
              cwd: root,
              encoding: 'buffer',
              windowsHide: true,
              maxBuffer: 32 * 1024 * 1024,
            })
          ).stdout;
      await write(join(temp, name), bytes);
    }
    const candidate = await loadData(temp);
    validate(candidate.model);
    const photo = candidate.files.get('picture/avatar.jpg');
    if (photo)
      requireThat(photo.length > 100 && photo.readUInt16BE(0) === 0xffd8, '头像文件无效，请重新上传');
    log('✓ 个人资料、文章、头像与链接格式检查通过\n');
    const cli = join(dirname(createRequire(import.meta.url).resolve('astro/package.json')), 'astro.js');
    for (const task of ['check', 'build']) {
      log('\n正在运行 Astro ' + task + '\n');
      await run(temp, process.execPath, [cli, task], log);
    }
    await run(temp, process.execPath, ['scripts/fix-static-paths.mjs'], log);
    await verifyFiles(temp);
    log('\n✓ 网站构建和本地资源检查通过\n');
  } finally {
    if (dirname(temp) === dir) await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

export class Publisher {
  constructor(root) {
    this.root = root;
    this.job = null;
    this.checked = null;
  }
  start(kind, task) {
    requireThat(!this.job || this.job.done, '已有检查或发布正在进行');
    const job = (this.job = {
      id: randomUUID(),
      kind,
      lines: [],
      done: false,
      ok: false,
      started: new Date().toISOString(),
    });
    const log = (s) => {
      job.lines.push(clean(s));
      if (job.lines.length > 600) job.lines.shift();
    };
    job.promise = (async () => {
      try {
        job.result = await task(log);
        job.ok = true;
      } catch (e) {
        job.error = e.message;
        log('\n' + e.message + '\n');
      } finally {
        if (kind === 'publish') {
          const history = await local(this.root, 'history', []).catch(() => []);
          await putLocal(
            this.root,
            'history',
            [
              { id: job.id, started: job.started, ok: job.ok, error: job.error, result: job.result },
              ...history,
            ].slice(0, 30),
          ).catch(() => {});
        }
        job.done = true;
      }
    })();
    return job.id;
  }
  check(paths, revision) {
    this.checked = null;
    return this.start('check', async (log) => {
      const p = await plan(this.root),
        gitStatus = p.git;
      requireThat(!gitStatus.error, gitStatus.error);
      requireThat(revision === p.revision, '文件或远程信息已改变，请返回编辑并重新打开发布窗口');
      requireThat(gitStatus.branch === 'main', '自动部署监听 main 分支，请先切回 main 后发布');
      requireThat(paths.length || gitStatus.ahead.length, '没有待发布内容，请先保存修改，或选择要发布的文件');
      requireThat(
        paths.every((path) => allowed(path) && p.files.some((f) => f.path === path)),
        '发布文件列表已经变化，请重新检查',
      );
      requireThat(
        p.files.every((f) => !f.required || paths.includes(f.path)),
        '首次发布需要同时提交网站配套文件',
      );
      const head = (await git(this.root, 'rev-parse', 'HEAD')).trim();
      await checkCandidate(this.root, head, paths, log);
      const current = await plan(this.root);
      requireThat(
        head === (await git(this.root, 'rev-parse', 'HEAD')).trim(),
        '检查期间 Git 版本发生变化，请重新检查',
      );
      const selected = paths.map((path) => current.files.find((f) => f.path === path));
      requireThat(selected.every(Boolean), '检查期间文件发生变化，请重新检查');
      for (const f of selected)
        requireThat(
          p.files.find((x) => x.path === f.path)?.hash === f.hash,
          '检查期间内容发生变化，请重新检查',
        );
      this.checked = { id: randomUUID(), paths, files: selected, head, git: gitStatus };
      return this.checked;
    });
  }
  publish(id, message) {
    const checked = this.checked;
    requireThat(checked && checked.id === id, '请先完成发布前检查');
    this.checked = null;
    return this.start('publish', async (log) => {
      const p = await plan(this.root);
      requireThat(
        p.git.branch === checked.git.branch &&
          p.git.remote === checked.git.remote &&
          p.git.url === checked.git.url &&
          JSON.stringify(p.git.ahead) === JSON.stringify(checked.git.ahead),
        'Git 发布目标或待推送提交发生变化，请重新检查',
      );
      requireThat(
        (await git(this.root, 'rev-parse', 'HEAD')).trim() === checked.head,
        'Git 版本已发生变化，请重新检查',
      );
      for (const old of checked.files) {
        const f = p.files.find((x) => x.path === old.path);
        requireThat(f && f.hash === old.hash, '文件已改变，请重新执行发布前检查');
      }
      if (checked.paths.length) {
        log('正在提交已确认的文件。其他暂存内容会保留。\n');
        await run(this.root, 'git', ['--literal-pathspecs', 'add', '--', ...checked.paths], log);
        await run(
          this.root,
          'git',
          [
            '--literal-pathspecs',
            'commit',
            '--only',
            '-m',
            message?.trim() || 'content: update blog from Studio',
            '--',
            ...checked.paths,
          ],
          log,
        );
      }
      log('\n正在推送到 ' + checked.git.remote + '/main\n');
      const commit = (await git(this.root, 'rev-parse', 'HEAD')).trim();
      await run(this.root, 'git', ['push', checked.git.remote, commit + ':refs/heads/main'], log);
      const pending = await local(this.root, 'pending', {});
      for (const path of checked.paths) delete pending[path];
      await putLocal(this.root, 'pending', pending);
      return {
        commit: commit.slice(0, 8),
        message: '已推送到 GitHub，等待 GitHub Actions 完成部署。',
        url: checked.git.url.replace(/\.git$/, '') + '/actions',
      };
    });
  }
}
