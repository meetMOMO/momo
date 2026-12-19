// 208. Use a disposable product database and a separate loopback-only child per Letta arm.
// Only aggregate metrics and synthetic case IDs leave the child. No external account or model.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';
import { postgresLab } from './postgres-lab.mjs';
import { productArm, lettaArm } from '../apps/eval/dist/comparison-arms.js';
import { recommend, runComparison } from '../apps/eval/dist/comparison.js';
import { isolatedTrial } from '../apps/eval/dist/letta.js';
import { prepareProvider } from '../apps/eval/dist/letta-config.js';
import { commitProfile } from '../apps/eval/dist/letta-trial.js';
import { localModel, respond } from '../apps/eval/tests/letta-loopback.ts';
import { screen, reviewVerdict } from '../packages/core/dist/index.js';
import { createOllamaProvider } from '../packages/llm/dist/index.js';

const model = 'qwen3:8b';
const local = await localModel(model);
async function measure(arm) {
  const {
    reports: [report]
  } = await runComparison([arm]);
  assert.equal((await localModel(model)).digest, local.digest);
  return { ...report, digest: local.digest, externalCost: 0 };
}

async function candidate(group) {
  const { LettaAgentClient } = await import('../apps/eval/tests/comparison-client.ts');
  const routingModel = 'gpt-5.4';
  const provider = createOllamaProvider({ origin: 'http://127.0.0.1:11434', model }).provider;
  let calls = 0;
  const server = createServer(async (request, response) => {
    try {
      const body = await json(request);
      assert.equal(body.model, routingModel);
      assert.ok(++calls <= 180);
      respond(response, routingModel, await local.reply(body));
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
        model,
        routingModel,
        connect: () => new LettaAgentClient({ backend: 'local' }),
        writeProfile: commitProfile,
        screen: async input => (await screen(input, provider.screen, 8000)).kind === 'normal',
        review: async text => reviewVerdict(await provider.review(text, 'trial', AbortSignal.timeout(60000))).approved
      })
    );
    return { ...report, sdkCalls: calls };
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

async function isolated(group) {
  return isolatedTrial(async (cwd, env) => {
    const child = fork(new URL(import.meta.url), [group], {
      cwd,
      env: { ...env, NODE_OPTIONS: '--import=' + new URL('../apps/eval/tests/loopback-only.ts', import.meta.url) },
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
    return report;
  });
}

if (process.send) {
  const group = process.argv[2];
  assert.ok(['B', 'C'].includes(group));
  process.send(await candidate(group));
  process.disconnect();
} else {
  const { withProduct } = await import('../apps/api/tests/comparison.local.ts');
  const reports = [];
  const record = report => {
    reports.push(report);
    console.log(JSON.stringify(report));
  };
  await postgresLab('208', ({ address }) =>
    withProduct(address, async request => {
      record(await measure(productArm({ base: 'http://127.0.0.1', model, localModel: true, fetch: request })));
    })
  );
  for (const group of ['B', 'C']) record(await isolated(group));
  const decision = recommend(reports);
  console.log(JSON.stringify(decision));
  if (decision.persistentIdentity !== 'candidate' || decision.reflection !== 'candidate') process.exitCode = 1;
}
