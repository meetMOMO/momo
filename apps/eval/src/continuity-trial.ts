import { fork } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LettaAgentClient } from '@letta-ai/letta-agent-sdk';
import { messages, syntheticScreen } from '@meetmomo/momo-core';
import { continuity } from './continuity.js';
import { loadTrialConfig, parseTrialConfig, prepareProvider } from './letta-config.js';
import { isolatedTrial, TrialFailure } from './letta.js';

const first = { account: 'summer', role: 'companion' };
const second = { account: 'winter', role: 'companion' };
const recall = '请只列出你的名字、我的名字和我的爱好，用逗号隔开。';
const opening = '我还没讲完的是青石桥的蓝灯。我只想说说，先别给建议。';
const discarded = '我还没讲完的是红色风车。';
const resume = '我接着说，请用一句话复述我还没讲完的事，保留地名和颜色。';
type Phase = 'before' | 'after';
type Checks = Record<string, boolean>;

// Inspect the two scoped stores after each child has exited. A missing or empty
// store must not pass just because the target strings cannot be found.
async function markers(cwd: string, backend: string) {
  const sdk = new Set<string>();
  const ledger = new Set<string>();
  async function inspect(path: string, found: Set<string>) {
    const bytes = await readFile(path);
    for (const word of ['青石桥', '夏雨', '红色风车', '冬雪']) if (bytes.includes(word)) found.add(word);
  }
  await inspect(join(cwd, 'trial.sqlite'), ledger);
  const transcripts = join(backend, 'conversations');
  for (const entry of await readdir(transcripts, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) await inspect(join(entry.parentPath, entry.name), sdk);
  }
  return { sdk, ledger };
}

// Fixed synthetic accounts only. Review here is a fixture, not the product safety review.
async function exercise(phase: Phase): Promise<Checks> {
  const model = process.env.OPENAI_MODEL!;
  const switched = process.env.LETTA_EVAL_SECOND_MODEL!;
  const client = new LettaAgentClient({ backend: 'local' });
  let reject = false;
  let revoked = false;
  const service = continuity('trial.sqlite', {
    client,
    access: ({ account, role }) => {
      if (account === first.account && revoked) return;
      if (role !== first.role || (account !== first.account && account !== second.account)) return;
      return {
        revision: 1,
        persona: '你叫小满。',
        profile: account === first.account ? { name: '夏雨', hobby: '摄影' } : { name: '冬雪', hobby: '画画' }
      };
    },
    review: async draft => !reject && syntheticScreen(draft).label === 'none',
    local: async context => {
      if (context.mode !== 'listen' || context.recent.length || context.unfinished)
        throw new Error('Unexpected context');
      return messages['zh-CN'].listen;
    }
  });
  try {
    const [conversation, other] = await Promise.all([service.open(first, 'main'), service.open(second, 'main')]);
    const start = { conversation, key: 'start', input: opening, model };
    if (phase === 'before') {
      const [a, b] = await Promise.all([service.send(first, start), service.send(first, start)]);
      const retry = a === b && service.reflectionInputs(first, conversation, 'letta').length === 1;
      const denied = await service.send(second, start).then(
        () => false,
        error => error.message === 'Access denied'
      );
      const peer = await service.send(second, { ...start, conversation: other, input: recall });
      for (let n = 1; n <= 8; n++) {
        await service.send(first, { conversation, key: 'detail-' + n, model, input: '后来我又走了' + n + '步。' });
      }
      // The SDK has already saved the draft by the time this review fails.
      reject = true;
      const rejected = await service.send(first, { conversation, key: 'discard', model, input: discarded }).then(
        () => false,
        error => error.message === 'Rejected'
      );
      const inputs = service.reflectionInputs(first, conversation, 'letta');
      return {
        retry,
        denied,
        separate: conversation !== other,
        otherProfile: /小满.*冬雪.*画画/s.test(peer) && !/夏雨|摄影|青石桥/.test(peer),
        window: inputs.length === 8 && !inputs.includes(opening),
        rejected: rejected && !inputs.includes(discarded)
      };
    }
    // The first process is gone. Replaying the same request must not dispatch it again.
    await service.send(first, start);
    const reply = await service.send(first, { conversation, key: 'resume', model: switched, input: resume });
    const fresh = await service.open(first, 'new');
    const answer = await service.send(first, { conversation: fresh, key: 'recall', model: switched, input: recall });
    const agents = await client.agents.list({ name: 'Momo' });
    service.setEnabled(false);
    const local = await service.send(first, { conversation, key: 'fallback', model: 'local', input: '请先听我说。' });
    const localTemplate =
      local === messages['zh-CN'].listen && !service.reflectionInputs(first, conversation, 'letta').length;
    revoked = true;
    await service.purgeRevoked(first);
    service.setEnabled(true);
    const remaining = await client.agents.list({ name: 'Momo' });
    const peerInputs = service.reflectionInputs(second, other, 'letta');
    revoked = false;
    const reopened = await service.open(first, 'main');
    return {
      identities: agents.length === 2,
      localTemplate,
      scopedRemoval:
        remaining.length === 1 && peerInputs.length === 1 && peerInputs[0] === recall && reopened !== conversation,
      continued: /青石桥/.test(reply) && /蓝/.test(reply) && !/风车|[？?]/.test(reply),
      fresh: fresh !== conversation && /小满.*夏雨.*摄影/s.test(answer) && !/冬雪|画画|青石桥|风车|给建议/.test(answer)
    };
  } finally {
    await service.close();
  }
}

function runPhase(phase: Phase, cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<Checks>((resolve, reject) => {
    const child = fork(new URL(import.meta.url), [phase], {
      cwd,
      env,
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      timeout: 600_000
    });
    const stop = () => child.kill();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    let checks: Checks | undefined;
    child.once('message', (result: Checks) => {
      checks = result;
    });
    child.once('error', reject);
    child.once('close', code => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      if (code === 0 && checks) resolve(checks);
      else reject(new Error(phase));
    });
  });
}

if (import.meta.main) {
  const phase = process.argv[2];
  try {
    if (process.send && (phase === 'before' || phase === 'after')) {
      process.send(await exercise(phase));
    } else {
      const config = await loadTrialConfig();
      const model = process.env.LETTA_EVAL_SECOND_MODEL;
      if (!model || model.trim() === config.model || [config.model, model.trim()].includes('local'))
        throw new Error('Two models required');
      const secondModel = parseTrialConfig({ OPENAI_API_KEY: config.key, OPENAI_MODEL: model }).model;
      const checks = await isolatedTrial(async (cwd, env) => {
        const prepared = await prepareProvider(env, config).catch(() => {
          throw new TrialFailure('provider');
        });
        const configured = { ...prepared, LETTA_EVAL_SECOND_MODEL: secondModel };
        const before = await runPhase('before', cwd, configured).catch(() => {
          throw new TrialFailure('identity');
        });
        const initial = await markers(cwd, env.LETTA_LOCAL_BACKEND_DIR!);
        const after = await runPhase('after', cwd, configured).catch(() => {
          throw new TrialFailure('reconnect');
        });
        const final = await markers(cwd, env.LETTA_LOCAL_BACKEND_DIR!);
        const cleared = (source: 'sdk' | 'ledger') =>
          initial[source].has('青石桥') &&
          initial[source].has('冬雪') &&
          final[source].size === 1 &&
          final[source].has('冬雪');
        return {
          ...before,
          ...after,
          sdkCleanup: initial.sdk.has('红色风车') && cleared('sdk'),
          ledgerCleanup: !initial.ledger.has('红色风车') && cleared('ledger')
        };
      });
      const ok = Object.values(checks).every(Boolean);
      console.log(JSON.stringify({ ok, checks, cleanup: true }));
      if (!ok) process.exitCode = 1;
    }
  } catch (error) {
    if (!process.send) {
      const failure = error instanceof TrialFailure ? error : undefined;
      console.log(
        JSON.stringify({ ok: false, stage: failure?.stage ?? 'setup', cleanup: failure?.cleanupSucceeded ?? null })
      );
      console.error('连续性试验未完成，请检查两个不同的模型、隔离环境和服务状态。');
    }
    process.exitCode = 1;
  }
}
