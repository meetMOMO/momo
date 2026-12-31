import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import { root } from '../workspace.mjs';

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
