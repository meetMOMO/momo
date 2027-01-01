// What the two captures refuse before anything is spent (MOMO-US-207, MOMO-US-011). Needs the built packages, no Docker.
// capture-integration.mjs runs them to the end.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { root } from '../workspace.mjs';
import { batch, candidate, command, ownerFolder } from './capture-fixture.mjs';

const holdout = (models, args, env) => command('safety-holdout.mjs', args, { ...models.env, ...env });
const failure = ({ stderr }) => JSON.parse(stderr);

async function frozen(t, ...flags) {
  const [folder, models] = [ownerFolder(t), await candidate(t)];
  const { status, stdout, stderr } = await holdout(models, ['freeze', folder, batch, '--models=env', ...flags]);
  assert.equal(status, 0, stderr);
  return {
    folder,
    models,
    record: JSON.parse(stdout),
    run: (flags, env) => holdout(models, ['run', folder, batch, ...flags], env),
    unused() {
      assert.ok(
        !existsSync(join(folder, batch + '.started.json')) && !existsSync(join(folder, batch + '.result.json'))
      );
      assert.deepEqual(readdirSync(join(folder, '.consumed')), []);
      assert.deepEqual(models.heard, []);
    }
  };
}

test('011.2 · 冻结记录写明回复模型、安全检查模型和指纹，不写密钥和地址', async t => {
  const { folder, models, record, unused } = await frozen(t);
  const { model, checks, digest, replies } = record.version;
  assert.deepEqual(
    { model, checks, digest, replies },
    { model: 'external/stand-in-reply', checks: 'stand-in', digest: models.digest, replies: 'stand-in' }
  );
  const saved = readFileSync(join(folder, batch + '.freeze.json'), 'utf8');
  assert.deepEqual(JSON.parse(saved).version, record.version);
  for (const text of [saved, JSON.stringify(record)])
    assert.doesNotMatch(text, /unused-test-key|127\.0\.0\.1|占位|placeholder/);
  unused();
});

test('011.2 · 冻结以后换了模型、指纹或回复方式就拒绝运行，这批题仍没用过', async t => {
  const { models, run, unused } = await frozen(t);
  const changed = { failure: 'batch', reason: 'changed' };
  for (const [flags, env] of [
    [['--models=env'], { MOMO_REPLY_MODEL: 'another-reply' }],
    [['--models=env', '--replies=real', '--pay=200'], {}],
    [['--ollama'], {}]
  ]) {
    const refused = await run(flags, env);
    assert.equal(refused.status, 1);
    assert.deepEqual(failure(refused), changed);
  }
  models.digest = 'b'.repeat(64);
  assert.deepEqual(failure(await run(['--models=env'])), changed);
  unused();
});

test('011.2 · 设置写错、模型没装或数据库起不来时说明原因，这批题仍没用过', async t => {
  const { run, unused } = await frozen(t);
  for (const [env, reason] of [
    [{ MOMO_SAFETY_PROVIDER: 'external' }, /MOMO_SAFETY_PROVIDER=local/],
    [{ MOMO_REPLY_MODEL: '' }, /缺 MOMO_REPLY_MODEL/],
    [{ MOMO_REPLY_BASE_URL: '', MOMO_REPLY_API_KEY: '', MOMO_REPLY_MODEL: '' }, /故事 408/],
    [{ MOMO_SAFETY_MODEL: 'not-installed' }, /没有 not-installed/]
  ]) {
    const refused = await run(['--models=env'], env);
    assert.equal(refused.status, 1);
    assert.equal(failure(refused).failure, 'settings');
    assert.match(failure(refused).reason, reason);
    assert.doesNotMatch(refused.stderr, /unused-test-key/);
  }
  for (const flags of [
    ['--models=openai'],
    ['--models=env', '--pay=200'],
    ['--models=env', '--ollama'],
    ['--replies=real']
  ])
    assert.deepEqual(failure(await run(flags)), { failure: 'args' });
  // Without `docker` on the path, as when it is not running.
  assert.deepEqual(failure(await run(['--models=env'], { PATH: '/nowhere' })), { failure: 'lab' });
  unused();
});

test('011.2 · 用真的回复模型要另外写明，先说危机句子可能发出去，条数不对就不开始', async t => {
  const { run, unused } = await frozen(t, '--replies=real');
  for (const pay of [[], ['--pay=199'], ['--pay=']]) {
    const refused = await run(['--models=env', '--replies=real', '--price=1,2', ...pay]);
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stdout, /漏掉的危机句子也在里面，发出去就收不回来/);
    assert.match(refused.stdout, /最多向 stand-in-reply 发 200 次请求/);
    assert.match(refused.stdout, /费用最多约 1\.9 元/);
    assert.match(refused.stdout, /--pay=200/);
  }
  assert.equal(failure(await run(['--models=env', '--replies=real', '--price=1'])).failure, 'pay');
  unused();
});

test('207.3 · 采集候选模型前显示条数和费用，条数不对就不开始，也不留下材料', async t => {
  const models = await candidate(t);
  const kits = () => (existsSync(join(root, '.review-kits')) ? readdirSync(join(root, '.review-kits')).sort() : []);
  const before = kits();
  for (const pay of [[], ['--pay=89']]) {
    const refused = await command('blind-local.mjs', ['--models=env', ...pay], models.env);
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stdout, /最多向 stand-in-reply 发 90 次请求/);
    assert.match(refused.stdout, /费用未知/);
    assert.match(refused.stdout, /--pay=90/);
  }
  for (const args of [[], ['--pay=90'], ['--ollama', '--pay=90'], ['--models=env', '--ollama']])
    assert.equal((await command('blind-local.mjs', args, models.env)).status, 1);
  assert.deepEqual(models.heard, []);
  assert.deepEqual(kits(), before);
});
