// 208. Use a disposable product database and a separate loopback-only child per Letta arm.
// Only aggregate metrics and synthetic case IDs leave the child. No external account or model.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { globSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { json } from 'node:stream/consumers';
import { postgresLab } from './postgres-lab.mjs';
import { retrievalEvidence } from './comparison-evidence.mjs';
import { archiveComparison } from './comparison-archive.mjs';
import { calendar, clockComplete, matchesClock } from './comparison-clock.mjs';
import { root } from './workspace.mjs';
import { productArm, lettaArm } from '../apps/eval/dist/comparison-arms.js';
import { recommend, runComparison } from '../apps/eval/dist/comparison.js';
import { independentHoldout as holdout } from '../apps/eval/dist/comparison-independent.js';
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
  set: 'comparison-4',
  candidateGuidance: 'turn-language-and-questions-1',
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

async function candidate(group) {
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
    const report = await measure(
      lettaArm({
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
      })
    );
    return { ...report, attempts: { ...attempts, sdk: calls }, checked };
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

async function isolated(group) {
  assert.equal(fingerprint(), batch.build, 'Build changed between comparison arms');
  return isolatedTrial(async (cwd, env) => {
    const child = fork(new URL(import.meta.url), [group], {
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
  process.send(await candidate(group));
  process.disconnect();
} else {
  process.exitCode = await archiveComparison(
    join(root, '.review-kits'),
    { model, digest: local.digest, batch },
    group => (group === 'A' ? measureProduct() : isolated(group)),
    decide
  );
}
