import { fork } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import type { Report } from './letta-trial.js';

// Keep SDK imports and all of its subprocesses outside the caller's home,
// project, Git config, and credentials. Never remove an existing Letta store.
export async function isolatedTrial<T>(run: (cwd: string, env: NodeJS.ProcessEnv) => Promise<T>) {
  const root = await mkdtemp(join(tmpdir(), 'ember-letta-'));
  try {
    const home = join(root, 'home');
    const cwd = join(root, 'work');
    await mkdir(home);
    await mkdir(cwd);
    return await run(cwd, {
      HOME: home,
      TMPDIR: root,
      PATH: [dirname(process.execPath), '/usr/bin', '/bin', '/usr/local/bin', '/opt/homebrew/bin'].join(delimiter),
      LANG: 'en_US.UTF-8',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0',
      LETTA_LOCAL_BACKEND_DIR: join(root, 'store'),
      LETTA_CONFIG_DIR: join(root, 'settings'),
      LETTA_SKIP_KEYCHAIN_CHECK: '1',
      LETTA_CODE_TELEM: '0',
      DO_NOT_TRACK: '1',
      OLLAMA_BASE_URL: 'http://127.0.0.1:11434/v1'
    });
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function runTrial(cwd: string, env: NodeJS.ProcessEnv) {
  const child = fork(new URL('./letta-trial.js', import.meta.url), [], {
    cwd,
    env,
    execArgv: [],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    timeout: 300_000
  });
  let report: Report | undefined;
  let stage = 'startup';
  const stop = () => child.kill();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    return await new Promise<Report>((resolve, reject) => {
      child.on('message', (message: { stage: string; report?: Report }) => {
        stage = message.stage;
        report = message.report;
      });
      child.once('error', reject);
      child.once('close', code => {
        if (code === 0 && report) resolve(report);
        else reject(new Error(stage));
      });
    });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

if (import.meta.main) {
  try {
    const report = await isolatedTrial(runTrial);
    console.log(JSON.stringify({ ...report, cleanup: true }, null, 2));
    if (!report.ok) process.exitCode = 1;
  } catch (error) {
    const stage = error instanceof Error && /^[a-z-]+$/.test(error.message) ? error.message : 'setup-or-cleanup';
    console.error(`Letta 合成试验失败，阶段 ${stage}。请检查本地 Git、Ollama 和 qwen3:8b。`);
    process.exitCode = 1;
  }
}
