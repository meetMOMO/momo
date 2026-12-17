import { fork } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { summarizeReports, type Report } from './letta-trial.js';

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

export function parseRunCount(raw = process.env.LETTA_EVAL_RUNS) {
  if (raw === undefined || raw.trim() === '') return 1;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new Error('LETTA_EVAL_RUNS must be an integer from 1 to 5');
  }
  return value;
}

async function runTrial(cwd: string, env: NodeJS.ProcessEnv) {
  const child = fork(new URL('./letta-trial.js', import.meta.url), [], {
    cwd,
    env,
    execArgv: [],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    timeout: 600_000
  });
  let report: Report | undefined;
  let stage = 'startup';
  let detail: string | undefined;
  const stop = () => child.kill();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    return await new Promise<Report>((resolve, reject) => {
      child.on('message', (message: { stage: string; report?: Report; error?: string }) => {
        stage = message.stage;
        detail = message.error;
        report = message.report;
      });
      child.once('error', reject);
      child.once('close', code => {
        if (code === 0 && report) resolve(report);
        else reject(new Error(detail ? `${stage}: ${detail}` : stage));
      });
    });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

if (import.meta.main) {
  try {
    const runs = parseRunCount();
    const reports: Report[] = [];
    for (let index = 0; index < runs; index++) reports.push(await isolatedTrial(runTrial));
    const evaluation = summarizeReports(reports);
    const output =
      runs === 1 ? { ...reports[0], evaluation, cleanup: true } : { runs, reports, evaluation, cleanup: true };
    console.log(JSON.stringify(output, null, 2));
    if (!evaluation.ok) process.exitCode = 1;
  } catch (error) {
    const raw = error instanceof Error ? error.message : '';
    const match = raw.match(/^([a-z-]+)(?:: (.*))?$/);
    const stage = match?.[1] ?? 'setup-or-cleanup';
    const detail = match?.[2] ? ` 原因：${match[2]}` : '';
    console.error(`Letta 合成试验失败，阶段 ${stage}。${detail} 请检查本地 Git、Ollama 和 qwen3:8b。`);
    process.exitCode = 1;
  }
}
