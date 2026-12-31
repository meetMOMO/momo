// MOMO-US-413 AC1 and AC2 with the real scanner. It is downloaded, unless the check that CI runs before has left it there.
//   node --test scripts/audit/secrets-integration.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { root } from '../workspace.mjs';
import { fetchScanner, scan } from './secrets.mjs';

let folder, scanner;
before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'momo-secrets-test-'));
  scanner = await fetchScanner(folder);
});
after(() => rmSync(folder, { recursive: true, force: true }));

// Made up here on every run, so that this file has none to let through.
const key = () => randomBytes(32).toString('hex');
const word = size => randomBytes(size).toString('base64').replace(/[+/=]/g, 'x').slice(0, size);
const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'pem', type: 'pkcs8' });

function repository() {
  const place = mkdtempSync(join(folder, 'repo-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
      cwd: place,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  git('init', '-q', '-b', 'main');
  const commit = (files, message = 'test: 改动') => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(place, name), text);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  return { place, git, commit, look: range => scan({ scanner, repo: place, range }) };
}
const where = found => found.map(({ path, line }) => `${path}:${line}`);

test('413.1 · 备份密钥、供应商密钥、私钥和带口令的数据库地址都查得出，写明文件和行，不显示内容', () => {
  const kinds = {
    'backup.env': ['MOMO_DOMAIN=momo.invalid\nMOMO_BACKUP_KEY=', key(), 2],
    'backup.md': ['# 说明\n\n备份密钥：`', key(), 3],
    'backup-table.md': ['| 名称 | 值 |\n| --- | --- |\n| 备份密钥 | ', key(), 3],
    'bailian.env': ['MOMO_REPLY_API_KEY=', `sk-${randomBytes(16).toString('hex')}`, 1],
    'bailian.md': ['百炼的密钥是 ', `sk-${randomBytes(16).toString('hex')}`, 1],
    'bailian-space.env': ['\nBAILIAN_TTS_API_KEY=', `sk-ws-${word(40)}`, 2],
    'minimax.env': ['MINIMAX_API_KEY=', `sk-api-${word(90)}`, 1],
    'openai.ts': ['const key = "', `sk-proj-${word(74)}T3BlbkFJ${word(74)}`, 1],
    'server.pem': ['', pem, 1],
    'apple.env': ['MOMO_APPLE_PRIVATE_KEY=', pem.replace(/-----[^-]+-----|\n/g, ''), 1],
    'database.env': ['A=1\nB=2\nDATABASE_URL=postgres://momo_api:', `${word(20)}@db.momo.internal/momo`, 3],
    'database.ts': ["connect('postgres://momo_api:", `${key()}@203.0.113.9:5432/momo`, 1]
  };
  const { place, commit } = repository();
  const base = commit({ 'README.md': '# 说明\n' });
  const next = commit(Object.fromEntries(Object.entries(kinds).map(([name, [text, value]]) => [name, text + value])));
  // Exactly what the log of CI shows.
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(root, 'scripts/audit/secrets.mjs'), `${base}..HEAD`],
    { cwd: place, encoding: 'utf8' }
  );
  const log = stdout + stderr;
  assert.equal(status, 1, log);
  for (const [name, [, value, line]] of Object.entries(kinds)) {
    assert.match(log, new RegExp(`^${name}:${line} · \\S+ · 提交 ${next.slice(0, 12)}$`, 'm'), name);
    for (let at = 0; at + 8 <= value.length; at++) {
      const part = value.slice(at, at + 8);
      // The first line of a private key is the same for all of them.
      if (!/-----|PRIVATE|BEGIN/.test(part)) assert.ok(!log.includes(part), `${name} shows a part of the value`);
    }
  }
  // A later commit does not help, so the message has to say what does.
  assert.match(log, /每个提交里都去掉[^\n]*--amend[^\n]*强制推送/);
});

test('413.1 · 下载过的扫描工具下一次接着用，核对过校验值，不再下载', async t => {
  const fetched = t.mock.method(globalThis, 'fetch', () => assert.fail('it was downloaded again'));
  await fetchScanner(mkdtempSync(join(folder, 'again-')));
  assert.equal(fetched.mock.callCount(), 0);
});

test('413.1 · 后来的提交里删掉了也算，合并时带进来的、写在提交说明里的也算，代码里写放行没有用', () => {
  const { git, commit, look } = repository();
  const base = commit({ 'a.env': 'A=1\n' });
  const leaked = commit({ 'a.env': `A=1\nMOMO_BACKUP_KEY=${key()}\n` });
  commit({ 'a.env': 'A=1\n' });
  assert.deepEqual(look(), []);
  const [found, ...rest] = look(`${base}..HEAD`);
  assert.deepEqual([found.path, found.line, found.commit, rest], ['a.env', 2, leaked, []]);

  git('checkout', '-q', '-b', 'side', base);
  commit({ 'b.txt': 'b\n' });
  git('merge', '-q', '--no-commit', 'main');
  const merge = commit({ 'c.env': `MOMO_BACKUP_KEY=${key()}\n` });
  git('rm', '-q', 'c.env');
  commit({});
  assert.deepEqual(
    look('main..HEAD').map(({ path, commit }) => [path, commit]),
    [['c.env', merge]]
  );

  const before = commit({});
  commit({}, `test: 说明\n\n备份密钥 ${key()}`);
  assert.deepEqual(where(look(`${before}..HEAD`)), ['undefined:3']);
  commit({ 'd.ts': `const password = '${word(16)}7'; // betterleaks:allow gitleaks:allow\n` });
  assert.deepEqual(where(look()), ['d.ts:1']);
});

test('413.1 · 后面跟着中文说明的口令、只有字母的口令和几个单词连成的口令也查得出', () => {
  const letters = size => Array.from(randomBytes(size), byte => String.fromCharCode(97 + (byte % 26))).join('');
  const texts = [
    `password: ${word(15)}7（测试账号）`,
    `ADMIN_PASSWORD=${letters(16)}（管理员）`,
    `登录 momo，password: ${word(15)}7，每周换一次`,
    `password: "${word(8)} a1${word(8)}"`,
    `ADMIN_PASSWORD=${letters(12)}`,
    `DATABASE_URL=postgres://momo_api:${letters(12)}@db.momo.internal/momo`,
    `ADMIN_PASSWORD=${[5, 6, 7, 5].map(letters).join('-')}`
  ];
  const { commit, look } = repository();
  commit({ 'notes.md': texts.join('\n') });
  assert.deepEqual(
    where(look()),
    texts.map((_, at) => `notes.md:${at + 1}`)
  );
});

test('413.1 · 二进制文件里的也查得出，后来的提交里删掉了也算', () => {
  const { git, commit, look } = repository();
  const base = commit({ 'a.txt': 'a\n' });
  const text = `MOMO_BACKUP_KEY=${key()}\n`;
  const leaked = commit({ '数据 1.db': Buffer.concat([Buffer.alloc(64), Buffer.from(text)]) });
  assert.deepEqual(where(look()), ['数据 1.db:1']);
  git('rm', '-q', '数据 1.db');
  commit({});
  assert.deepEqual(
    look(`${base}..HEAD`).map(({ path, commit }) => [path, commit]),
    [['数据 1.db', leaked]]
  );
});

test('413.2 · 仓库现在的内容通过，明显的假值通过，以前的历史不再重复报', () => {
  assert.deepEqual(where(scan({ scanner, repo: root })), []);
  const { commit, look } = repository();
  commit({ 'README.md': `备份密钥 ${key()}\n` });
  const base = commit({ 'README.md': '# 说明\n' });
  commit({
    'login.ts':
      "login({ user: 'sample', password: 'sample-password' });\nlogin({ password: 'sample-password-413' });\n",
    'compose.yaml': 'DATABASE_URL: postgres://momo_api:local-api@postgres/momo\n'
  });
  assert.deepEqual(look(`${base}..HEAD`), []);
});

test('413.1 · 没有查完就不算通过', () => {
  const { place, commit, look } = repository();
  const base = commit({ 'a.txt': 'a\n' });
  const second = commit({ 'a.txt': 'b\n' });
  assert.throws(() => look(`${'1'.repeat(40)}..HEAD`));
  rmSync(join(place, '.git/objects', second.slice(0, 2), second.slice(2)));
  assert.throws(() => look(`${base}..HEAD`));
  assert.throws(() => scan({ scanner: '/usr/bin/false', repo: root }), /没有做完/);
});
