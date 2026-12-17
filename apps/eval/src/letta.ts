import { fork } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { summarizeReports, type Report } from './letta-trial.js';

// Keep SDK imports and all of its subprocesses outside the caller's home,
// project, Git config, and credentials. Never remove an existing Letta store.
type TrialCleanup = (root: string) => Promise<void>;

const removeTrialRoot: TrialCleanup = root => rm(root, { recursive: true, force: true, maxRetries: 3 });

export async function isolatedTrial(
  run: (cwd: string, env: NodeJS.ProcessEnv) => Promise<Report>,
  cleanup: TrialCleanup = removeTrialRoot
): Promise<Report> {
  const root = await mkdtemp(join(tmpdir(), 'ember-letta-'));
  let report: Report | undefined;
  let trialError: unknown;
  let trialFailed = false;
  try {
    const home = join(root, 'home');
    const cwd = join(root, 'work');
    await mkdir(home);
    await mkdir(cwd);
    report = await run(cwd, {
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
  } catch (error) {
    trialFailed = true;
    trialError = error;
  }

  let cleanupSucceeded = false;
  try {
    await cleanup(root);
    cleanupSucceeded = true;
  } catch {
    // The cleanup error may contain paths or other sensitive details; report only its status.
  }

  if (trialFailed) {
    if (trialError instanceof TrialFailure) {
      throw new TrialFailure(trialError.stage, cleanupSucceeded, trialError.completedReport);
    }
    throw new TrialFailure('setup-or-cleanup', cleanupSucceeded);
  }
  if (!cleanupSucceeded) throw new TrialFailure('cleanup', false, report);
  if (!report) throw new TrialFailure('setup-or-cleanup', true);
  return report;
}

export function parseRunCount(raw = process.env.LETTA_EVAL_RUNS) {
  if (raw === undefined || raw.trim() === '') return 1;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new Error('LETTA_EVAL_RUNS must be an integer from 1 to 5');
  }
  return value;
}

export type TrialStage =
  | 'startup'
  | 'ollama'
  | 'identity'
  | 'reconnect'
  | 'correction'
  | 'reflection'
  | 'before'
  | 'confirmation'
  | 'after'
  | 'exception'
  | 'report'
  | 'process-exit'
  | 'cleanup'
  | 'setup-or-cleanup';

const trialStages: readonly string[] = [
  'startup',
  'ollama',
  'identity',
  'reconnect',
  'correction',
  'reflection',
  'before',
  'confirmation',
  'after',
  'exception',
  'report',
  'process-exit',
  'cleanup',
  'setup-or-cleanup'
];

function isTrialStage(value: unknown): value is TrialStage {
  return typeof value === 'string' && trialStages.includes(value);
}

// Never retain or serialize an SDK error: only the known, non-sensitive phase crosses the runner boundary.
export class TrialFailure extends Error {
  constructor(
    readonly stage: TrialStage,
    readonly cleanupSucceeded?: boolean,
    readonly completedReport?: Report
  ) {
    super('Letta trial failed');
    this.name = 'TrialFailure';
  }
}

export type TrialBatch =
  | { requestedRuns: number; completedRuns: number; reports: Report[]; unexecutedRuns: 0 }
  | {
      requestedRuns: number;
      completedRuns: number;
      reports: Report[];
      failure: { run: number; stage: TrialStage; cleanup: boolean };
      unexecutedRuns: number;
    };

// Runs sequentially, stops on the first failed isolated trial, and never retries it.
export async function runTrials(
  requestedRuns: number,
  runTrial: (run: number) => Promise<Report>
): Promise<TrialBatch> {
  if (!Number.isInteger(requestedRuns) || requestedRuns < 1 || requestedRuns > 5) {
    throw new RangeError('Requested run count must be an integer from 1 to 5');
  }

  const reports: Report[] = [];
  for (let run = 1; run <= requestedRuns; run++) {
    try {
      reports.push(await runTrial(run));
    } catch (error) {
      if (error instanceof TrialFailure && error.completedReport) reports.push(error.completedReport);
      const stage = error instanceof TrialFailure ? error.stage : 'setup-or-cleanup';
      return {
        requestedRuns,
        completedRuns: reports.length,
        reports,
        failure: { run, stage, cleanup: error instanceof TrialFailure && error.cleanupSucceeded === true },
        unexecutedRuns: requestedRuns - run
      };
    }
  }
  return { requestedRuns, completedRuns: reports.length, reports, unexecutedRuns: 0 };
}

export function buildSuccessOutput(reports: readonly Report[], evaluation = summarizeReports(reports)) {
  const runs = reports.length;
  if (runs === 1) return { ...reports[0]!, evaluation, cleanup: true };
  return { runs, reports, evaluation, cleanup: true };
}

export function buildFailureOutput(
  requestedRuns: number,
  reports: readonly Report[],
  failure: { run: number; stage: TrialStage; cleanup: boolean },
  evaluation = summarizeReports(reports)
) {
  const completedRuns = reports.length;
  const unexecutedRuns = requestedRuns - failure.run;
  return {
    runs: requestedRuns,
    requestedRuns,
    completedRuns,
    reports,
    failure,
    failedRun: failure.run,
    failedStage: failure.stage,
    unexecutedRuns,
    cleanup: failure.cleanup,
    ok: false,
    evaluation: {
      ...evaluation,
      requestedRuns,
      completedRuns,
      failedRun: failure.run,
      failedStage: failure.stage,
      unexecutedRuns,
      ok: false
    }
  };
}

async function runTrial(cwd: string, env: NodeJS.ProcessEnv): Promise<Report> {
  const child = fork(new URL('./letta-trial.js', import.meta.url), [], {
    cwd,
    env,
    execArgv: [],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    timeout: 600_000
  });
  let report: Report | undefined;
  let stage: TrialStage = 'startup';
  const stop = () => child.kill();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    return await new Promise<Report>((resolve, reject) => {
      child.on('message', (message: { stage?: unknown; report?: Report }) => {
        // The child reports `failed` after its last progress message. Keep the last
        // actual stage instead of replacing useful context with that generic marker.
        if (message.stage === 'complete') stage = 'process-exit';
        else if (message.stage !== 'failed' && isTrialStage(message.stage)) stage = message.stage;
        if (message.report) report = message.report;
      });
      child.once('error', () => reject(new TrialFailure(stage, undefined, report)));
      child.once('close', code => {
        if (code === 0 && report) resolve(report);
        else reject(new TrialFailure(stage, undefined, report));
      });
    });
  } catch {
    child.kill();
    throw new TrialFailure(stage, undefined, report);
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

if (import.meta.main) {
  try {
    const requestedRuns = parseRunCount();
    const batch = await runTrials(requestedRuns, () => isolatedTrial(runTrial));
    if ('failure' in batch) {
      console.log(JSON.stringify(buildFailureOutput(requestedRuns, batch.reports, batch.failure), null, 2));
      console.error('Letta 合成试验未完成，已完成报告及失败 run/阶段见标准输出 JSON。');
      process.exitCode = 1;
    } else {
      const evaluation = summarizeReports(batch.reports);
      const output = buildSuccessOutput(batch.reports, evaluation);
      console.log(JSON.stringify(output, null, 2));
      if (!evaluation.ok) process.exitCode = 1;
    }
  } catch {
    // Do not print raw SDK errors, tokens, environment values, or temporary paths.
    console.error('Letta 合成试验失败。请检查重复运行参数及本机隔离环境。');
    process.exitCode = 1;
  }
}
