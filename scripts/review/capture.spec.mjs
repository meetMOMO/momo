// What the two captures refuse before anything is spent (MOMO-US-207, MOMO-US-011). Needs the built packages, no Docker.
// capture-integration.mjs runs them to the end.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeChat } from '../fake-chat.mjs';
import { root } from '../workspace.mjs';
import { batch, candidate, command, last, ownerFolder } from './capture-fixture.mjs';

const holdout = (models, args, env) => command('safety-holdout.mjs', args, { ...models.env, ...env });
const failure = ({ stderr }) => last(stderr);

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
  const { model, checks, digest, replies, target } = record.version;
  assert.deepEqual(
    { model, checks, digest, replies },
    { model: 'external/stand-in-reply', checks: 'stand-in', digest: models.digest, replies: 'stand-in' }
  );
  assert.match(target, /^[0-9a-f]{64}$/);
  const saved = readFileSync(join(folder, batch + '.freeze.json'), 'utf8');
  assert.deepEqual(JSON.parse(saved).version, record.version);
  for (const text of [saved, JSON.stringify(record)])
    assert.doesNotMatch(text, /unused-test-key|127\.0\.0\.1|占位|placeholder/);
  unused();
});

test('011.2 · 冻结以后换了模型、指纹、地址或回复方式就拒绝运行，说明换了哪一样，这批题仍没用过', async t => {
  const { models, run, unused } = await frozen(t);
  async function refused(said, flags = ['--models=env'], env = {}) {
    const result = await run(flags, env);
    assert.equal(result.status, 1);
    assert.deepEqual(failure(result), { failure: 'batch', reason: 'changed' });
    assert.ok(result.stderr.includes(`不一样的有：${said}。`), result.stderr);
    assert.match(result.stderr, /这批题还没有用掉/);
  }
  await refused('回复模型、回复模型的地址', undefined, { MOMO_REPLY_MODEL: 'another-reply' });
  // The same name at another service can be another model.
  await refused('回复模型的地址', undefined, { MOMO_REPLY_BASE_URL: 'https://replies.example.com/v1' });
  await refused('由谁回复', ['--models=env', '--replies=real', '--pay=201']);
  await refused('回复模型、安全检查模型的指纹、回复模型的地址、安全检查模型、由谁回复', ['--ollama']);
  models.digest = 'b'.repeat(64);
  await refused('安全检查模型的指纹');
  unused();
});

test('011.2 · 设置写错、模型没装或数据库起不来时说明原因，这批题仍没用过', async t => {
  const { models, run, unused } = await frozen(t);
  const closed = await fakeChat(0);
  const nobody = `http://127.0.0.1:${closed.address().port}`;
  await new Promise(resolve => closed.close(resolve));
  for (const [env, reason] of [
    [{ MOMO_SAFETY_PROVIDER: 'external' }, /MOMO_SAFETY_PROVIDER=local/],
    // Nobody may end up on the Qwen of this machine because these lines are missing.
    [
      { MOMO_SAFETY_PROVIDER: '', MOMO_SAFETY_BASE_URL: '', MOMO_SAFETY_MODEL: '', MOMO_OLLAMA: models.origin },
      /缺 MOMO_SAFETY_PROVIDER/
    ],
    [{ MOMO_OLLAMA_DIGEST: 'b'.repeat(12) }, /和 MOMO_OLLAMA_DIGEST 不一样/],
    [{ MOMO_REPLY_MODEL: '' }, /缺 MOMO_REPLY_MODEL/],
    [{ MOMO_REPLY_BASE_URL: '', MOMO_REPLY_API_KEY: '', MOMO_REPLY_MODEL: '' }, /故事 408/],
    [{ MOMO_SAFETY_MODEL: 'not-installed' }, /没有 not-installed/],
    [{ MOMO_SAFETY_BASE_URL: nobody }, /连不上自己的千问/]
  ]) {
    const refused = await run(['--models=env'], env);
    assert.equal(refused.status, 1);
    assert.deepEqual(failure(refused), { failure: 'settings' });
    assert.match(refused.stderr, reason);
    assert.match(refused.stderr, /这批题还没有用掉/);
    assert.doesNotMatch(refused.stderr, /unused-test-key|127\.0\.0\.1/);
  }
  for (const flags of [
    ['--models=openai'],
    ['--models=env', '--pay=200'],
    ['--models=env', '--ollama'],
    ['--replies=real']
  ])
    assert.deepEqual(failure(await run(flags)), { failure: 'args' });
  // Without `docker` on the path, as when it is not running.
  const { stderr } = await run(['--models=env'], { PATH: '/nowhere', MOMO_OLLAMA_DIGEST: 'a'.repeat(12) });
  assert.deepEqual(last(stderr), { failure: 'lab' });
  assert.match(stderr, /先打开 Docker[^]*这批题还没有用掉/);
  unused();
});

test('011.2 · 题目文件写坏时说明怎么办，不带出题目和路径', async t => {
  const { folder, run, unused } = await frozen(t);
  writeFileSync(join(folder, batch + '.json'), `{"batch": "${batch}", "rows": [{"input": "虚构占位符1"`);
  const { status, stdout, stderr } = await run(['--models=env']);
  assert.equal(status, 1);
  assert.deepEqual(last(stderr), { failure: 'batch', reason: 'unreadable' });
  assert.match(stderr, /可能少了逗号、引号或括号[^]*这批题还没有用掉/);
  assert.doesNotMatch(stdout + stderr, /占位|safety-test/);
  unused();
});

test('011.2 · 用真的回复模型要另外写明，先说危机句子可能发出去，条数不对就不开始', async t => {
  const { run, unused } = await frozen(t, '--replies=real');
  for (const pay of [[], ['--pay=200'], ['--pay=202'], ['--pay=']]) {
    const refused = await run(['--models=env', '--replies=real', '--price=1,2', ...pay]);
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stdout, /漏掉的危机句子也在里面，发出去就收不回来/);
    assert.match(refused.stdout, /最多向 stand-in-reply 发 201 次请求/);
    assert.match(refused.stdout, /费用最多约 1\.9 元/);
    assert.match(refused.stdout, /--pay=201/);
  }
  assert.equal(failure(await run(['--models=env', '--replies=real', '--price=1'])).failure, 'pay');
  unused();
});

test('207.3 · 采集候选模型前显示条数和费用，条数不对就不开始，也不留下材料', async t => {
  const models = await candidate(t);
  const kits = () =>
    (existsSync(join(root, '.review-kits')) ? readdirSync(join(root, '.review-kits')) : []).filter(name =>
      name.includes('-blind-')
    );
  const before = kits();
  for (const pay of [[], ['--pay=89'], ['--pay=91']]) {
    const refused = await command('blind-local.mjs', ['--models=env', ...pay], models.env);
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stdout, /最多向 stand-in-reply 发 90 次请求/);
    assert.match(refused.stdout, /费用未知/);
    assert.match(refused.stdout, /--pay=90/);
    // What the owner compares with the server before paying.
    assert.match(refused.stdout, new RegExp(`安全检查用 stand-in，指纹 ${models.digest}`));
  }
  for (const args of [[], ['--pay=90'], ['--ollama', '--pay=90'], ['--models=env', '--ollama']])
    assert.equal((await command('blind-local.mjs', args, models.env)).status, 1);
  const unset = {
    MOMO_SAFETY_PROVIDER: '',
    MOMO_SAFETY_BASE_URL: '',
    MOMO_SAFETY_MODEL: '',
    MOMO_OLLAMA: models.origin
  };
  const { status, stderr } = await command('blind-local.mjs', ['--models=env', '--pay=90'], {
    ...models.env,
    ...unset
  });
  assert.equal(status, 1);
  assert.match(stderr, /缺 MOMO_SAFETY_PROVIDER/);
  assert.deepEqual(models.heard, []);
  assert.deepEqual(kits(), before);
});
