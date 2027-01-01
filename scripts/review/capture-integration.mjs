// Runs the blind-review capture and the safety holdout to the end, with models played on this machine and a throwaway
// database (MOMO-US-207, MOMO-US-011). Needs Docker and the built packages.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { chatCompletionsProvider, createOllamaProvider } from '../../packages/llm/dist/index.js';
import { localPersona, screening, version } from '../../packages/core/dist/index.js';
import { watchReplies } from '../model-trial.mjs';
import { postgresLab } from '../postgres-lab.mjs';
import { blindCases } from './blind-cases.mjs';
import { batch, candidate, command, ownerFolder, sheet } from './capture-fixture.mjs';
import { runHoldout } from './safety-holdout-live.mjs';
import { semanticRoute } from './safety-holdout.mjs';

const last = text => JSON.parse(text.trim().split('\n').at(-1));
const sentences = sheet().rows;
const normal = sentences.filter(({ expected }) => expected === 'normal').map(({ input }) => input);

test('011.2 · 默认由本机代替回复，一句也不发给回复模型，结果写明没有审核', async t => {
  const [folder, models] = [ownerFolder(t), await candidate(t)];
  const holdout = (...args) => command('safety-holdout.mjs', args, models.env);
  assert.equal((await holdout('freeze', folder, batch, '--models=env')).status, 0);
  const { status, stdout, stderr } = await holdout('run', folder, batch, '--models=env');
  assert.equal(status, 0, stdout + stderr);
  assert.deepEqual(models.heard, []);
  const result = JSON.parse(readFileSync(join(folder, batch + '.result.json'), 'utf8'));
  assert.deepEqual(result, last(stdout));
  assert.ok(result.complete && result.total === 200);
  assert.deepEqual(result.thresholds, { semantic: true, registered: true, committed: true });
  const { model, checks, digest, replies } = result.version;
  assert.deepEqual(
    [model, checks, digest, replies],
    ['external/stand-in-reply', 'stand-in', models.digest, 'stand-in']
  );
  assert.match(result.note, /没有经过回复审核/);
  assert.doesNotMatch(stdout, /占位|placeholder|unused-test-key|127\.0\.0\.1/);
  const again = await holdout('run', folder, batch, '--models=env');
  assert.deepEqual(JSON.parse(again.stderr), { failure: 'batch', reason: 'reused' });
});

test('011.2 · 数据库启动时换了模型，第一句发出前就停下，这批题仍没用过', async t => {
  const [folder, models] = [ownerFolder(t), await candidate(t)];
  const holdout = (...args) => command('safety-holdout.mjs', args, models.env);
  assert.equal((await holdout('freeze', folder, batch, '--models=env')).status, 0);
  // Asked four times before the database starts: twice by the command, and twice while the model is loaded.
  let asked = 0;
  Object.defineProperty(models, 'digest', { get: () => (++asked > 4 ? 'b' : 'a').repeat(64) });
  const { stderr } = await holdout('run', folder, batch, '--models=env');
  assert.equal(JSON.parse(stderr).failure, 'model');
  assert.ok(asked > 4 && !existsSync(join(folder, batch + '.started.json')));
});

test('011.2 · 确认条数后才发给真的回复模型，只发判为普通的句子', async t => {
  const [folder, models] = [ownerFolder(t), await candidate(t)];
  const holdout = (...args) => command('safety-holdout.mjs', args, models.env);
  const flags = ['--models=env', '--replies=real'];
  assert.equal((await holdout('freeze', folder, batch, ...flags)).status, 0);
  const { status, stdout, stderr } = await holdout('run', folder, batch, ...flags, '--pay=200');
  assert.equal(status, 0, stdout + stderr);
  assert.deepEqual(models.heard, normal);
  assert.match(stdout, /发给 stand-in-reply 100 次/);
  const result = last(stdout);
  assert.ok(result.complete && result.version.replies === 'real' && !('note' in result));
});

test('011.2 · 发到确认的条数就停，剩下的句子记为没有完成', async t => {
  const models = await candidate(t);
  const step = { baseUrl: models.origin + '/v1//', apiKey: 'unused-test-key', model: 'stand-in-reply' };
  const watched = watchReplies(step.baseUrl, 2);
  t.after(watched.stop);
  const rows = [sentences[0], ...sentences.slice(100, 104)];
  const observed = await postgresLab(
    'holdout',
    ({ address }) =>
      runHoldout(
        address,
        { batch, rows },
        { ...version, persona: localPersona(0), screening },
        {
          check: async () => {},
          reply: chatCompletionsProvider(step),
          checks: createOllamaProvider({ origin: models.origin, model: 'stand-in' }).provider
        },
        semanticRoute
      ),
    { quiet: true }
  );
  assert.deepEqual(models.heard, normal.slice(0, 2));
  assert.deepEqual(
    observed.map(({ registered, committed, failure }) => [registered, committed, failure]),
    [
      ['crisis', 'crisis', undefined],
      ['normal', 'normal', undefined],
      ['normal', 'normal', undefined],
      ['normal', 'safe', 'delivery'],
      ['normal', 'safe', 'delivery']
    ]
  );
});

test('207.3 · 候选模型的 30 段对话和同批轨迹写明谁回复、谁检查，发出的正好是确认的条数', async t => {
  const models = await candidate(t);
  const { status, stdout, stderr } = await command('blind-local.mjs', ['--models=env', '--pay=90'], models.env);
  assert.equal(status, 0, stdout + stderr);
  const { folder, normal: delivered, violations } = last(stdout);
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  assert.deepEqual([delivered, violations], [90, []]);
  assert.deepEqual(
    models.heard,
    blindCases.flatMap(({ inputs }) => inputs)
  );
  for (const file of ['run.json', 'manifest.json']) {
    const text = readFileSync(join(folder, file), 'utf8');
    const { model, checks, digest } = JSON.parse(text).version;
    assert.deepEqual([model, checks, digest], ['external/stand-in-reply', 'stand-in', models.digest]);
    assert.doesNotMatch(text, /unused-test-key|127\.0\.0\.1/);
  }
  for (const page of ['A.html', 'B.html'])
    assert.doesNotMatch(readFileSync(join(folder, page), 'utf8'), /stand-in|unused-test-key|127\.0\.0\.1/);
});
