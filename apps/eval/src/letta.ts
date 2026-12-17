import { fork } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { loadTrialConfig, prepareProvider } from './letta-config.js';
import { summarizeReports, type Report } from './letta-trial.js';

export { parseRunCount } from './letta-config.js';

type TrialCleanup = (root: string) => Promise<void>;

const removeTrialRoot: TrialCleanup = root => rm(root, { recursive: true, force: true, maxRetries: 3 });

// Keep SDK subprocesses outside the caller's home, project, Git config and credentials.
// Only remove the fresh directory created for this trial.
export async function isolatedTrial<T = Report>(
  run: (cwd: string, env: NodeJS.ProcessEnv) => Promise<T>,
  cleanup: TrialCleanup = removeTrialRoot
): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), 'ember-letta-'));
  let outcome: { report: T } | { error: unknown };
  try {
    const home = join(root, 'home');
    const cwd = join(root, 'work');
    await mkdir(home);
    await mkdir(cwd);
    const report = await run(cwd, {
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
      DO_NOT_TRACK: '1'
    });
    outcome = { report };
  } catch (error) {
    outcome = { error };
  }

  let cleanupSucceeded = false;
  try {
    await cleanup(root);
    cleanupSucceeded = true;
  } catch {
    // Cleanup errors can include sensitive paths. Only expose whether removal succeeded.
  }

  if ('error' in outcome) {
    const { error } = outcome;
    // Preserve the callback's rejection for direct callers. runTrials sanitizes unknown errors.
    if (!(error instanceof TrialFailure)) throw error;
    throw new TrialFailure(error.stage, cleanupSucceeded && error.cleanupSucceeded !== false, error.completedReport);
  }
  if (!cleanupSucceeded) throw new TrialFailure('cleanup', false, outcome.report as Report | undefined);
  return outcome.report;
}

const trialStages = [
  'startup',
  'provider',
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
] as const;

export type TrialStage = (typeof trialStages)[number];

function isTrialStage(value: unknown): value is TrialStage {
  return trialStages.some(stage => stage === value);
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
      const failure = error instanceof TrialFailure && isTrialStage(error.stage) ? error : undefined;
      if (failure?.completedReport) reports.push(failure.completedReport);
      const stage = failure?.stage ?? 'setup-or-cleanup';
      return {
        requestedRuns,
        completedRuns: reports.length,
        reports,
        failure: { run, stage, cleanup: stage !== 'cleanup' && failure?.cleanupSucceeded === true },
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

// Successful API responses are also external input. Avoid echoing credentials or
// a private endpoint if a provider returns either inside an otherwise valid reply.
export function formatTrialOutput(output: unknown, config: { key: string; baseURL: string }) {
  return JSON.stringify(
    output,
    (_, value) =>
      typeof value === 'string'
        ? value.replaceAll(config.baseURL, '[endpoint]').replaceAll(config.key, '[redacted]')
        : value,
    2
  );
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
        if (message.stage === 'complete') {
          stage = 'process-exit';
          report = message.report;
        } else if (isTrialStage(message.stage)) stage = message.stage;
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
    const config = await loadTrialConfig();
    const requestedRuns = config.runs;
    const batch = await runTrials(requestedRuns, () =>
      isolatedTrial(async (cwd, env) => {
        const childEnv = await prepareProvider(env, config).catch(() => {
          throw new TrialFailure('provider');
        });
        return runTrial(cwd, childEnv);
      })
    );
    if ('failure' in batch) {
      console.log(formatTrialOutput(buildFailureOutput(requestedRuns, batch.reports, batch.failure), config));
      console.error('Letta 合成试验未完成，已完成报告及失败 run/阶段见标准输出 JSON。');
      process.exitCode = 1;
    } else {
      const evaluation = summarizeReports(batch.reports);
      const output = buildSuccessOutput(batch.reports, evaluation);
      console.log(formatTrialOutput(output, config));
      if (!evaluation.ok) process.exitCode = 1;
    }
  } catch {
    // Do not print raw SDK errors, tokens, environment values, or temporary paths.
    console.error(
      'Letta 合成试验失败。请检查 .env 的 OPENAI_API_KEY、OPENAI_MODEL、OPENAI_BASE_URL、LETTA_EVAL_RUNS 及本机隔离环境。'
    );
    process.exitCode = 1;
  }
}
