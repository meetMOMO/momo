import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { describe, expiry, remind } from './testflight.mjs';

// MOMO-US-614 AC 7. GitHub is a list here: nothing is sent.
const live = { version: '0.1.0', build: 3, uploaded: '2027-01-10' };
function github(...titles) {
  const issues = titles.map(title => ({ title }));
  const gh = (_, action, ...args) => {
    if (action === 'list') return JSON.stringify(issues);
    issues.unshift({ title: args[args.indexOf('--title') + 1], body: args[args.indexOf('--body') + 1] });
    return '';
  };
  return { gh, issues };
}

test('614.7 · 上传后第 76 天起提醒一次，剩 5 天和到期时各再提醒一次，关掉的不重复', () => {
  const { gh, issues } = github('别的问题');
  const seen = {};
  for (let day = 0; day <= 95; day++) {
    const today = new Date(Date.parse(live.uploaded) + day * 86_400_000).toISOString().slice(0, 10);
    const title = remind(live, today, gh);
    if (title) seen[today] = title;
  }
  assert.deepEqual(seen, {
    '2027-03-27': 'iPhone 测试版 0.1.0（3）14 天内失效',
    '2027-04-05': 'iPhone 测试版 0.1.0（3）5 天内失效',
    '2027-04-10': 'iPhone 测试版 0.1.0（3）到期了'
  });
  assert.equal(issues.length, 4);
  assert.match(issues[2].body, /2027-01-10 上传，2027-04-10 失效，还有 14 天/);
});

test('614.7 · 漏跑几天以后照样提醒，记下新版以后不再提旧版', () => {
  const { gh, issues } = github();
  assert.equal(remind(live, '2027-04-01', gh), 'iPhone 测试版 0.1.0（3）14 天内失效');
  assert.equal(remind({ ...live, build: 4, uploaded: '2027-04-02' }, '2027-04-05', gh), undefined);
  assert.equal(issues.length, 1);
});

test('614.7 · 没有发过版本时不提醒，也不去问 GitHub', () => {
  const never = () => assert.fail('没有版本时不该调用 gh');
  assert.equal(remind(null, '2027-04-10', never), undefined);
  assert.match(describe(null, '2027-04-10'), /还没有发过/);
});

test('614.7 · 记录写错时报错，不会当成没有版本', () => {
  for (const [bad, part] of [
    [undefined, 'version'],
    [{ ...live, build: '3' }, 'build'],
    [{ ...live, uploaded: '2027-02-30' }, 'uploaded'],
    [{ ...live, uploaded: '2027/01/10' }, 'uploaded'],
    [{ ...live, uploaded: '2028-01-10' }, '不能晚于今天']
  ])
    assert.throws(() => expiry(bad, '2027-01-20'), new RegExp(part));
});

test('614.7 · 仓库里现在的记录是对的', () => {
  const file = JSON.parse(readFileSync(new URL('../apps/mobile/testflight.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(file), ['live']);
  const later = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  assert.doesNotThrow(() => expiry(file.live, later));
});
