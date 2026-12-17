import { expect, test } from 'vitest';
import { buildFailureOutput, buildSuccessOutput, runTrials, TrialFailure } from '../src/letta.ts';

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

function report(run = 1) {
  return {
    ok: true,
    model: 'qwen3:8b',
    modelSettingsApplied: true,
    runFixture: run,
    metrics: {
      identity: metric(5, 5),
      language: metric(5, 5),
      classification: metric(4, 4),
      questions: metric(5, 6, 1),
      currentFact: metric(2, 3, 1, [{ name: 'current-fact', reply: 'synthetic mismatch' }]),
      fact: {
        identityOrder: metric(2, 2),
        currentFact: metric(2, 3, 1, [{ name: 'current-fact', reply: 'synthetic mismatch' }]),
        hobbyLanguage: metric(2, 2),
        classification: metric(2, 2),
        questions: metric(3, 4, 1)
      }
    }
  };
}

test('successful single and repeated runs retain their compatible JSON envelopes and all report metrics', async () => {
  const one = report(1);
  const oneOutput = buildSuccessOutput([one]);
  expect(oneOutput).toMatchObject({ ...one, cleanup: true, evaluation: { runs: 1, ok: true } });
  expect(oneOutput.metrics.fact).toEqual(one.metrics.fact);
  expect(oneOutput.metrics.questions.skipped).toBe(1);

  const onePassingCopy = report(1);
  const oneFailingCopy = { ...report(2), ok: false };
  expect(buildSuccessOutput([onePassingCopy, oneFailingCopy]).evaluation.ok).toBe(false);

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
  expect(repeated.reports.map(item => item.runFixture)).toEqual([1, 2]);
  expect(repeated.reports[0].metrics.fact).toEqual(report(1).metrics.fact);
  expect(repeated.reports[1].metrics.fact.questions.skipped).toBe(1);
});

test('infrastructure failure retains completed reports, reports failed phase, counts unexecuted runs, and does not retry', async () => {
  const calls = [];
  const batch = await runTrials(5, async run => {
    calls.push(run);
    if (run === 3) throw new TrialFailure('reflection');
    return report(run);
  });

  expect(calls).toEqual([1, 2, 3]);
  expect(batch).toMatchObject({
    requestedRuns: 5,
    completedRuns: 2,
    unexecutedRuns: 2,
    failure: { run: 3, stage: 'reflection' }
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
  expect(output.reports.map(item => item.runFixture)).toEqual([1, 2]);
  expect(output.reports[0].metrics.fact).toEqual(report(1).metrics.fact);
  expect(output.reports[1].metrics.fact.currentFact.skipped).toBe(1);
  expect(output.evaluation.metrics.identity).toMatchObject({ passed: 10, total: 10, rate: 1 });
  expect(output.evaluation.ok).toBe(false);
});

test('unknown errors are sanitized and become an explicit isolation/setup phase', async () => {
  const sensitive = 'SDK token=secret /Users/private/tmp/ember-letta-abc';
  const batch = await runTrials(3, async run => {
    if (run === 1) throw new Error(sensitive);
    return report(run);
  });

  expect(batch).toMatchObject({
    requestedRuns: 3,
    completedRuns: 0,
    unexecutedRuns: 2,
    failure: { run: 1, stage: 'setup-or-cleanup' }
  });
  if (!('failure' in batch)) throw new Error('failed batch reported success');
  const output = JSON.stringify(buildFailureOutput(batch.requestedRuns, batch.reports, batch.failure));
  expect(output).not.toContain('secret');
  expect(output).not.toContain('/Users/private');
  expect(output).not.toContain(sensitive);
});

test('cleanup failures are visible while preserving the completed report and failed trial phase', async () => {
  const batch = await runTrials(2, async run => {
    if (run === 2) throw new TrialFailure('cleanup', true, report(run));
    return report(run);
  });
  if (!('failure' in batch)) throw new Error('failed batch reported success');

  expect(batch).toMatchObject({
    requestedRuns: 2,
    completedRuns: 2,
    failure: { run: 2, stage: 'cleanup', cleanup: false },
    unexecutedRuns: 0
  });
  const output = buildFailureOutput(batch.requestedRuns, batch.reports, batch.failure);
  expect(output).toMatchObject({ cleanup: false, failedRun: 2, failedStage: 'cleanup', ok: false });
  expect(output.reports).toEqual([report(1), report(2)]);
});
