import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import { root } from '../workspace.mjs';
import { fetchScanner } from './secrets.mjs';

// MOMO-US-413, the parts that need no download. secrets-integration.mjs runs the scanner.
const read = path => readFileSync(join(root, path), 'utf8');

test('413.2 · 放行的每一处上面都写了原因', () => {
  const [, filter] = /^filter = '''\n([\s\S]*?)'''$/m.exec(read('scripts/audit/secrets.toml'));
  const lines = filter.trim().split('\n');
  assert.ok(lines.length >= 2 && lines.length % 2 === 0);
  lines.forEach((line, at) => {
    if (at % 2 === 0) assert.match(line, /^\/\/ .*\p{Script=Han}.{7,}/u, line);
    else assert.match(line, at === 1 ? /^\(.+\)$/ : /^\|\| \(.+\)$/, line);
  });
  // The published rules stay on, all of them.
  assert.doesNotMatch(read('scripts/audit/secrets.toml'), /disabledRules|prefilter/);
});

test('413.1 · CI 在每个合并请求上逐个提交检查，它不通过，总的那项也不通过', () => {
  const { jobs } = parse(read('.github/workflows/ci.yml'));
  assert.ok(jobs.passed.needs.includes('secrets'));
  const [checkout] = jobs.secrets.steps;
  assert.equal(checkout.with['fetch-depth'], 0);
  const check = jobs.secrets.steps.find(({ run }) => run?.startsWith('node scripts/audit/secrets.mjs'));
  assert.match(check.env.RANGE, /'pull_request' && 'HEAD\^1\.\.HEAD\^2'/);
  assert.ok(!('if' in jobs.secrets) && !('continue-on-error' in jobs.secrets) && !('if' in check));
});

test('413.1 · 扫描工具下载不下来就再试两次，还是不行才算没有查成，内容不对就不用', async t => {
  const [folder, { TMPDIR }] = [mkdtempSync(join(tmpdir(), 'momo-fetch-')), process.env];
  // Not the one that an earlier run left in the usual place.
  process.env.TMPDIR = folder;
  t.after(() => {
    if (TMPDIR === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = TMPDIR;
    rmSync(folder, { recursive: true, force: true });
  });
  const answers = [
    () => new Response('', { status: 503 }),
    () => Promise.reject(new TypeError('fetch failed')),
    () => new Response('something else')
  ];
  const { mock } = t.mock.method(globalThis, 'fetch', async (_, { signal } = {}) => {
    assert.ok(signal, 'it would wait for ever');
    return answers.shift()();
  });
  await assert.rejects(fetchScanner(folder, 1), /校验值不一样/);
  assert.equal(mock.callCount(), 3);
  mock.mockImplementation(async () => new Response('', { status: 503 }));
  await assert.rejects(fetchScanner(folder, 1), /没有下载下来，试了三次（503）/);
  assert.equal(mock.callCount(), 6);
});

test('413.1 · 检查报得出的每一类密钥，更换步骤里都写了怎么换', () => {
  const steps = read('docs/rotate-credentials.md');
  for (const name of ['MOMO_REPLY_API_KEY', 'MINIMAX_API_KEY', 'MOMO_APPLE_PRIVATE_KEY', 'MOMO_DB_API_PASSWORD'])
    assert.match(steps, new RegExp(`^\\|.*\`${name}\`.*\\|$`, 'm'), name);
});
