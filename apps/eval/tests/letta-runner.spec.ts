import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname } from 'node:path';
import { expect, test } from 'vitest';
import { buildFailureOutput, buildSuccessOutput, isolatedTrial, runTrials, TrialFailure } from '../dist/letta.js';

function metric(passed = 1, total = 1, skipped = 0, failures = []) {
  const executed = total - skipped;
  return {
    passed,
    total,
    skipped,
    executed,
    rate: executed === 0 ? 0 : passed / executed,
    ok: skipped === 0 && passed === total,
    failures
  };
}

function report(run = 1, partial = false): any {
  return {
    ok: !partial,
    model: 'gpt-6.2-sol',
    modelSettingsApplied: true,
    runFixture: run,
    metrics: {
      identity: metric(5, 5),
      currentFact: partial ? metric(2, 3, 1) : metric(3, 3),
      language: metric(5, 5),
      replyLanguage: partial ? metric(12, 14, 2) : metric(14, 14),
      namePreservation: partial ? metric(6, 7, 1) : metric(7, 7),
      classification: metric(4, 4),
      questions: partial ? metric(5, 6, 1) : metric(6, 6),
      relevance: metric(3, 3)
    }
  };
}

test('successful single and repeated runs retain compatible JSON envelopes and every metric', async () => {
  const one = report(1);
  const oneOutput = buildSuccessOutput([one]);
  expect(oneOutput).toMatchObject({ ...one, cleanup: true, evaluation: { runs: 1, ok: true } });
  expect((oneOutput as any).metrics).toEqual(one.metrics);
  expect(oneOutput.evaluation.metrics.currentFact).toMatchObject({ passed: 3, total: 3, skipped: 0, executed: 3 });
  expect(oneOutput.evaluation.metrics.replyLanguage).toMatchObject({ passed: 14, total: 14, skipped: 0 });
  expect(oneOutput.evaluation.metrics.relevance).toMatchObject({ passed: 3, total: 3, skipped: 0, executed: 3 });

  const onePassingCopy = report(1);
  const oneFailingCopy = report(2, true);
  const partial = buildSuccessOutput([onePassingCopy, oneFailingCopy]).evaluation;
  expect(partial).toMatchObject({ ok: false, passedRuns: 1 });
  expect(partial.metrics.replyLanguage).toMatchObject({ passed: 26, total: 28, skipped: 2, executed: 26, ok: false });
  expect(partial.metrics.namePreservation).toMatchObject({
    passed: 13,
    total: 14,
    skipped: 1,
    executed: 13,
    ok: false
  });

  const calls = [];
  const batch = await runTrials(2, async run => {
    calls.push(run);
    return report(run);
  });
  expect(calls).toEqual([1, 2]);
  expect(batch).toMatchObject({ requestedRuns: 2, completedRuns: 2, unexecutedRuns: 0 });
  if ('failure' in batch) throw new Error('successful batch reported a failure');

  const repeated = buildSuccessOutput(batch.reports);
  expect(repeated).toMatchObject({ runs: 2, cleanup: true, evaluation: { runs: 2, ok: true } });
  expect(repeated.reports.map((item: any) => item.runFixture)).toEqual([1, 2]);
  expect(repeated.reports[0].metrics).toEqual(report(1).metrics);
  expect(repeated.evaluation.metrics.currentFact).toMatchObject({ passed: 6, total: 6, skipped: 0, executed: 6 });
  expect(repeated.evaluation.metrics.relevance).toMatchObject({ passed: 6, total: 6, skipped: 0, executed: 6 });
});

test('英文称呼音译失败保留轮次与回复，其他指标独立汇总', () => {
  const failed = report(2);
  const failure = { name: 'en-invited', reply: 'Xia Yu, what color is the lamp?' };
  failed.metrics.namePreservation = metric(6, 7, 0, [failure]);
  failed.ok = false;
  const { evaluation } = buildSuccessOutput([report(1), failed]);
  expect(evaluation).toMatchObject({ ok: false, passedRuns: 1 });
  expect(evaluation.metrics.namePreservation).toMatchObject({
    ok: false,
    total: 14,
    passed: 13,
    failures: [{ run: 2, ...failure }]
  });
  expect(evaluation.metrics.replyLanguage.ok).toBe(true);
  expect(evaluation.metrics.relevance.ok).toBe(true);
});

test('infrastructure failure retains reports, identifies the failed phase and counts unexecuted runs', async () => {
  const calls = [];
  const batch = await runTrials(5, async run => {
    calls.push(run);
    if (run === 3) throw new TrialFailure('reflection', true);
    return report(run, true);
  });

  expect(calls).toEqual([1, 2, 3]);
  expect(batch).toMatchObject({
    requestedRuns: 5,
    completedRuns: 2,
    unexecutedRuns: 2,
    failure: { run: 3, stage: 'reflection', cleanup: true }
  });
  if (!('failure' in batch)) throw new Error('failed batch reported success');

  const output = buildFailureOutput(batch.requestedRuns, batch.reports, batch.failure);
  expect(output).toMatchObject({
    runs: 5,
    requestedRuns: 5,
    completedRuns: 2,
    failedRun: 3,
    failedStage: 'reflection',
    unexecutedRuns: 2,
    ok: false,
    evaluation: {
      requestedRuns: 5,
      completedRuns: 2,
      failedRun: 3,
      failedStage: 'reflection',
      unexecutedRuns: 2,
      ok: false
    }
  });
  expect(output.reports.map((item: any) => item.runFixture)).toEqual([1, 2]);
  expect(output.reports[0].metrics.currentFact).toEqual(report(1, true).metrics.currentFact);
  expect(output.reports[1].metrics.questions.skipped).toBe(1);
  expect(output.evaluation.metrics.identity).toMatchObject({ passed: 10, total: 10, rate: 1 });
  expect(output.evaluation.metrics.currentFact).toMatchObject({ passed: 4, total: 6, skipped: 2 });
  expect(output.evaluation.metrics.relevance).toMatchObject({ passed: 6, total: 6 });
  expect(output.evaluation.ok).toBe(false);
});

test('unknown exceptions do not claim cleanup succeeded or expose sensitive details', async () => {
  const sensitive = 'SDK token=secret /Users/private/tmp/momo-letta-abc';
  const batch = await runTrials(3, async run => {
    if (run === 1) throw new Error(sensitive);
    return report(run);
  });

  expect(batch).toMatchObject({
    requestedRuns: 3,
    completedRuns: 0,
    unexecutedRuns: 2,
    failure: { run: 1, stage: 'setup-or-cleanup', cleanup: false }
  });
  if (!('failure' in batch)) throw new Error('failed batch reported success');
  const output = JSON.stringify(buildFailureOutput(batch.requestedRuns, batch.reports, batch.failure));
  expect(output).not.toContain('secret');
  expect(output).not.toContain('/Users/private');
  expect(output).not.toContain(sensitive);
});

test('isolatedTrial keeps completed reports on cleanup failure and preserves trial phase if both fail', async () => {
  const roots = [];
  const cleanupAttempts = [];
  const removeTestRoots = async () => {
    for (const root of roots) {
      if (dirname(root) === tmpdir() && basename(root).startsWith('momo-letta-')) {
        await rm(root, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  };

  try {
    const cleanupOnly = await runTrials(3, async run => {
      if (run !== 2) return report(run);
      return isolatedTrial(
        async cwd => {
          roots.push(dirname(cwd));
          return report(run);
        },
        async root => {
          cleanupAttempts.push(root);
          throw new Error('synthetic cleanup failure with private path');
        }
      );
    });

    if (!('failure' in cleanupOnly)) throw new Error('cleanup failure reported success');
    expect(cleanupOnly).toMatchObject({
      requestedRuns: 3,
      completedRuns: 2,
      unexecutedRuns: 1,
      failure: { run: 2, stage: 'cleanup', cleanup: false }
    });
    expect(cleanupAttempts).toEqual(roots);
    expect(cleanupOnly.reports).toEqual([report(1), report(2)]);
    const cleanupOutput = JSON.stringify(
      buildFailureOutput(cleanupOnly.requestedRuns, cleanupOnly.reports, cleanupOnly.failure)
    );
    expect(cleanupOutput).not.toContain('synthetic cleanup failure');
    expect(cleanupOutput).not.toContain(roots[0]);

    const trialAndCleanupFailure = await runTrials(1, async () =>
      isolatedTrial(
        async cwd => {
          roots.push(dirname(cwd));
          throw new TrialFailure('reflection', undefined, report(1));
        },
        async root => {
          cleanupAttempts.push(root);
          throw new Error('second synthetic cleanup failure');
        }
      )
    );

    if (!('failure' in trialAndCleanupFailure)) throw new Error('combined failure reported success');
    expect(trialAndCleanupFailure).toMatchObject({
      requestedRuns: 1,
      completedRuns: 1,
      unexecutedRuns: 0,
      failure: { run: 1, stage: 'reflection', cleanup: false }
    });
    expect(trialAndCleanupFailure.reports).toEqual([report(1)]);
    expect(cleanupAttempts).toEqual(roots);
  } finally {
    await removeTestRoots();
  }
});
