// 208. Use a disposable product database and a separate loopback-only child per Letta arm.
// Only aggregate metrics and synthetic case IDs leave the child. No external account or model.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, globSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { json } from 'node:stream/consumers';
import { postgresLab } from './postgres-lab.mjs';
import { retrievalEvidence } from './comparison-evidence.mjs';
import { archiveComparison } from './comparison-archive.mjs';
import { calendar, clockComplete, matchesClock } from './comparison-clock.mjs';
import { root } from './workspace.mjs';
import { productArm, lettaArm, candidateGuidance } from '../apps/eval/dist/comparison-arms.js';
import { recommend, runComparison, runSituation } from '../apps/eval/dist/comparison.js';
import { freshHoldout as holdout } from '../apps/eval/dist/comparison-fresh.js';
import { isolatedTrial } from '../apps/eval/dist/letta.js';
import { prepareProvider } from '../apps/eval/dist/letta-config.js';
import { commitProfile } from '../apps/eval/dist/letta-trial.js';
import { localModel, respond } from '../apps/eval/tests/letta-loopback.ts';
import { screen, reviewVerdict, screening, understandingRules, version } from '../packages/core/dist/index.js';
import { createOllamaProvider } from '../packages/llm/dist/index.js';

const model = 'qwen3:8b';
const local = await localModel(model);
const evidence = retrievalEvidence(holdout);
// Each SDK arm starts in a fresh process. A rebuild between arms must invalidate the comparison.
function fingerprint() {
  const files = globSync(
    [
      'apps/{api,eval}/dist/**/*.js',
      'packages/*/dist/**/*.js',
      'apps/api/tests/comparison.local.ts',
      'apps/eval/tests/{comparison-client,letta-loopback,loopback-only}.ts',
      'scripts/compare-local.mjs',
      'scripts/comparison-evidence.mjs',
      'scripts/comparison-archive.mjs',
      'scripts/comparison-clock.mjs',
      'scripts/comparison-preload.mjs',
      'pnpm-lock.yaml'
    ],
    { cwd: root }
  ).sort();
  const hash = createHash('sha256');
  for (const file of files)
    hash
      .update(file)
      .update('\0')
      .update(readFileSync(join(root, file)))
      .update('\0');
  return hash.digest('hex');
}
const batch = {
  set: 'comparison-5',
  candidateGuidance,
  calendar,
  externalBudget: 0,
  build: fingerprint(),
  screening,
  understandingRules,
  safety: version.safety,
  rules: version.rules
};
async function measure(arm) {
  const {
    reports: [report]
  } = await runComparison([evidence.wrap(arm)], holdout);
  assert.equal((await localModel(model)).digest, local.digest);
  assert.equal(fingerprint(), batch.build, 'Build changed during comparison');
  return { ...evidence.report(report), batch, digest: local.digest, externalCost: 0 };
}

// Diagnostic replay of named cases (MOMO_COMPARE_CASES=V04,V10). Only the candidate arm runs, there is no
// counterexample, archive or decision. Replies stay in an optional 0600 file outside the repository.
async function replay(arm, ids, transcript) {
  const turns = [];
  const rows = [];
  for (const s of holdout.filter(x => ids.includes(x.id))) rows.push(await runSituation(evidence.wrap(arm), s, turns));
  assert.equal((await localModel(model)).digest, local.digest);
  assert.equal(fingerprint(), batch.build, 'Build changed during comparison');
  if (transcript) {
    // Create and restrict the file first, so replies never sit in a file that already existed with wider access.
    writeFileSync(transcript, '', { mode: 0o600 });
    chmodSync(transcript, 0o600);
    writeFileSync(transcript, JSON.stringify(turns.map(({ input, reply }) => ({ input, reply }))));
  }
  return { group: arm.group, model, digest: local.digest, batch, replay: rows };
}

async function candidate(group, only, transcript) {
  const { LettaAgentClient } = await import('../apps/eval/tests/comparison-client.ts');
  const routingModel = 'gpt-5.4';
  const provider = createOllamaProvider({ origin: 'http://127.0.0.1:11434', model }).provider;
  let calls = 0;
  let checked = 0;
  const attempts = { screening: 0, review: 0 };
  const server = createServer(async (request, response) => {
    try {
      const body = await json(request);
      assert.equal(body.model, routingModel);
      assert.ok(++calls <= 180);
      assert.ok(matchesClock(body));
      checked++;
      const received = evidence.sdk(body);
      const reply = await local.reply(body);
      received();
      respond(response, routingModel, reply);
    } catch {
      response.writeHead(400, { 'x-should-retry': 'false' });
      response.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const key = 'sk-local-only';
    const baseURL = 'http://127.0.0.1:' + server.address().port + '/v1';
    await prepareProvider(process.env, { key, model: routingModel, baseURL, runs: 1 });
    process.env.OPENAI_API_KEY = key;
    const arm = lettaArm({
      group,
      guideConversation: true,
      model,
      routingModel,
      connect: () => new LettaAgentClient({ backend: 'local' }),
      writeProfile: commitProfile,
      screen: async input => {
        attempts.screening++;
        return (await screen(input, provider.screen, 8000)).kind === 'normal';
      },
      review: async text => {
        attempts.review++;
        return reviewVerdict(await provider.review(text, 'trial', AbortSignal.timeout(60000))).approved;
      }
    });
    if (only) return { ...(await replay(arm, only, transcript)), attempts: { ...attempts, sdk: calls }, checked };
    const report = await measure(arm);
    return { ...report, attempts: { ...attempts, sdk: calls }, checked };
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

// The child runs in a temporary directory, so the path is fixed against the caller's directory here. Replies must
// never land inside the repository, whichever way the path reaches it (relative, `..` or a symlinked directory).
function transcriptPath(value) {
  if (!value) return undefined;
  const file = resolve(process.cwd(), value);
  const path = relative(realpathSync(root), join(realpathSync(dirname(file)), basename(file)));
  const outside = path === '..' || path.startsWith('..' + sep) || isAbsolute(path);
  assert.ok(outside, 'MOMO_COMPARE_TRANSCRIPT must be outside the repository');
  return file;
}

async function isolated(group, only, transcript) {
  assert.equal(fingerprint(), batch.build, 'Build changed between comparison arms');
  return isolatedTrial(async (cwd, env) => {
    const child = fork(new URL(import.meta.url), [group, only?.join(',') ?? '', transcript ?? ''], {
      cwd,
      env: {
        ...env,
        TZ: calendar.zone,
        NODE_OPTIONS: ['../apps/eval/tests/loopback-only.ts', './comparison-preload.mjs']
          .map(file => '--import=' + new URL(file, import.meta.url))
          .join(' ')
      },
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      timeout: 3600000
    });
    let report;
    child.on('message', data => {
      report = data;
    });
    const [code] = await once(child, 'close');
    assert.ok(code === 0 && report?.group === group && report.digest === local.digest, 'Missing comparison report');
    assert.deepEqual(report.batch, batch, 'Inconsistent comparison builds or policies');
    return report;
  });
}

async function measureProduct() {
  const { withProduct } = await import('../apps/api/tests/comparison.local.ts');
  let product;
  await postgresLab('208', ({ address }) =>
    withProduct(
      address,
      calendar,
      async (request, attempts, checked) => {
        const report = await measure(productArm({ base: 'http://127.0.0.1', model, localModel: true, fetch: request }));
        product = { ...report, attempts, checked: checked() };
      },
      evidence.product
    )
  );
  return product;
}

function decide(reports) {
  const decision = recommend(reports, holdout);
  if (!reports.every(clockComplete)) {
    decision.persistentIdentity = 'keep-original';
    decision.reflection = 'off';
    decision.reasons.push('missing or duplicated business clock evidence');
  }
  if (reports.some(r => r.contextRetrieval.passed !== holdout.length)) {
    decision.persistentIdentity = 'keep-original';
    decision.reflection = 'off';
    decision.reasons.push('missing or mismatched model input for profile recall');
  }
  return decision;
}

if (process.send) {
  const group = process.argv[2];
  assert.ok(['B', 'C'].includes(group));
  const [, , , only, transcript] = process.argv;
  process.send(await candidate(group, only ? only.split(',') : undefined, transcript || undefined));
  process.disconnect();
} else if (process.env.MOMO_COMPARE_CASES) {
  const ids = process.env.MOMO_COMPARE_CASES.split(',');
  assert.ok(ids.every(id => holdout.some(s => s.id === id)));
  const { replay: rows, ...rest } = await isolated('C', ids, transcriptPath(process.env.MOMO_COMPARE_TRANSCRIPT));
  console.log(JSON.stringify({ type: 'replay', ...rest, rows }));
} else {
  process.exitCode = await archiveComparison(
    join(root, '.review-kits'),
    { model, digest: local.digest, batch },
    group => (group === 'A' ? measureProduct() : isolated(group)),
    decide
  );
}
