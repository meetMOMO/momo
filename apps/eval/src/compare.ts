import { fork } from 'node:child_process';
import { LettaAgentClient } from '@letta-ai/letta-agent-sdk';
import { loadTrialConfig, prepareProvider } from './letta-config.js';
import { formatTrialOutput, isolatedTrial } from './letta.js';
import { commitProfile } from './letta-trial.js';
import { productArm, lettaArm, type LettaClient } from './comparison-arms.js';
import { runComparison } from './comparison.js';

// `pnpm eval:compare` sends only the built-in synthetic scenarios. A needs the local dev API with the same
// OPENAI_MODEL (EMBER_COMPARE_API, default http://127.0.0.1:4870/api/local). B and C run Letta in a fresh,
// isolated home that is removed afterwards. The default test suite never calls this entry point.
type Result = Awaited<ReturnType<typeof runComparison>>;

async function child() {
  const model = process.env.OPENAI_MODEL;
  const api = process.env.EMBER_COMPARE_API;
  if (!model || !process.env.OPENAI_API_KEY || !api) throw new Error('Missing comparison configuration');
  const connect = () => new LettaAgentClient({ backend: 'local' }) as unknown as LettaClient;
  const result = await runComparison([
    productArm({ base: api, model }),
    lettaArm({ group: 'B', model, connect, writeProfile: commitProfile }),
    lettaArm({ group: 'C', model, connect, writeProfile: commitProfile })
  ]);
  process.send?.({ result });
}

function runChild(cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<Result>((resolve, reject) => {
    const process_ = fork(new URL(import.meta.url), ['--child'], {
      cwd,
      env,
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      timeout: 3_600_000
    });
    let result: Result | undefined;
    process_.on('message', (message: { result?: Result }) => {
      if (message.result) result = message.result;
    });
    process_.once('error', () => reject(new Error('comparison failed')));
    process_.once('close', code => (code === 0 && result ? resolve(result) : reject(new Error('comparison failed'))));
  });
}

if (import.meta.main) {
  if (process.argv.includes('--child')) {
    try {
      await child();
    } catch {
      process.exitCode = 1;
    }
  } else {
    try {
      const config = await loadTrialConfig();
      const api = process.env.EMBER_COMPARE_API ?? 'http://127.0.0.1:4870/api/local';
      const result = await isolatedTrial(async (cwd, env) =>
        runChild(cwd, { ...(await prepareProvider(env, config)), EMBER_COMPARE_API: api })
      );
      console.log(formatTrialOutput(result, config));
      if (result.decision.reflection !== 'candidate' || result.decision.persistentIdentity !== 'candidate')
        process.exitCode = 1;
    } catch {
      console.error('对照评估未完成。请检查 .env 的 OpenAI 配置、本机 API（EMBER_COMPARE_API）与 Letta 隔离环境。');
      process.exitCode = 1;
    }
  }
}
