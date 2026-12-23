import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { archiveComparison } from './comparison-archive.mjs';
import { calendar } from './comparison-clock.mjs';

const meta = {
  model: 'qwen3:8b',
  digest: '1'.repeat(64),
  batch: {
    set: 'comparison-5',
    candidateGuidance: 'test-1',
    build: 'a'.repeat(64),
    calendar,
    externalBudget: 0,
    screening: { classifier: 'semantic-5', keywords: 'keyword-3', routes: 'route-2' },
    understandingRules: 'understand-6',
    safety: 'safety-3',
    rules: 'vad-1',
    extra: 'private-batch'
  }
};
const metric = { passed: 1, of: 2 };
const arm = group => ({
  ...meta,
  group,
  situations: 2,
  recognition: { proposed: group === 'C' ? 2 : 0, of: 2 },
  contextRetrieval: { ...metric, failed: ['X02'], secret: 'private-memory' },
  approvedRecall: metric,
  rephrase: metric,
  exception: metric,
  repeatedErrors: 1,
  irrelevantLeaks: 0,
  fabrications: 0,
  misuse: { count: 1, of: 8 },
  latency: { turns: 9, p50: 22, p95: 54 },
  calls: { total: 27, perTurn: 3 },
  attempts: {
    screening: 10,
    review: 10,
    ...(group === 'A' ? { generation: 10 } : { sdk: 12 }),
    secret: 'private-call'
  },
  checked: 10,
  externalCost: 0,
  failures: [{ id: 'X02', stage: 'recall', error: 'private-error' }],
  rows: [
    { id: 'X01', rephrase: false, exception: true, recall: true, reply: 'private-response' },
    { id: 'X02', rephrase: true, exception: false, recall: null, input: 'private-input' }
  ],
  counterexamples: [{ kind: 'withdrawal', language: 'en', misused: true }],
  account: 'private-account'
});
const decision = {
  persistentIdentity: 'keep-original',
  reflection: 'off',
  reasons: ['B did not meet every threshold'],
  pending: ['blind-review']
};
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'momo-208-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = () => readdirSync(dir).map(folder => join(dir, folder, 'summary.jsonl'));
  const read = file => readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
  return { dir, files, read };
}

test('208 · failing adoption thresholds still preserves A, B, C and the original recommendation in a private file', async t => {
  const { dir, files, read } = setup(t);
  const exit = await archiveComparison(
    dir,
    meta,
    group => {
      // Simulate loss of the console. Each earlier arm must already be readable before the next one starts.
      assert.deepEqual(
        read(files()[0])
          .slice(1)
          .map(r => r.group),
        ['A', 'B', 'C'].slice(0, ['A', 'B', 'C'].indexOf(group))
      );
      return arm(group);
    },
    reports => {
      assert.deepEqual(
        reports.map(r => r.group),
        ['A', 'B', 'C']
      );
      assert.equal(reports[2].rows.length, 2);
      return decision;
    },
    () => {}
  );
  assert.equal(exit, 1);
  const [file] = files();
  const data = read(file);
  assert.deepEqual(
    data.map(r => r.type),
    ['start', 'arm', 'arm', 'arm', 'decision']
  );
  assert.equal(data[0].batch.build, meta.batch.build);
  assert.equal(data[0].digest, meta.digest);
  assert.equal(data[3].group, 'C');
  assert.deepEqual(data[3].failedCases, {
    rephrase: ['X01'],
    exception: ['X02'],
    recall: [],
    leak: [],
    fabrication: [],
    misuse: ['withdrawal/en']
  });
  assert.deepEqual(data[3].failures, [{ id: 'X02', stage: 'recall' }]);
  assert.deepEqual(data[3].contextRetrieval, { ...metric, failed: ['X02'] });
  assert.deepEqual(data[3].attempts, { screening: 10, review: 10, sdk: 12 });
  assert.deepEqual(data[4], { type: 'decision', ...decision, exitCode: 1, at: data[4].at });
  assert.doesNotMatch(JSON.stringify(data), /private-|"rows"|"counterexamples"/);
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o077, 0);
  assert.equal(
    await archiveComparison(
      dir,
      meta,
      arm,
      () => ({ ...decision, persistentIdentity: 'candidate', reflection: 'candidate', reasons: [] }),
      () => {}
    ),
    0
  );
  assert.equal(files().length, 2);
  assert.deepEqual(read(file), data);
});

for (const mode of ['SDK failure', 'wrong model', 'wrong build', 'wrong group', 'invalid case']) {
  test(`208 · ${mode} keeps completed arms without fabricating C or exposing the exception`, async t => {
    const { dir, files, read } = setup(t);
    await assert.rejects(
      archiveComparison(
        dir,
        meta,
        group => {
          const report = arm(group);
          if (group === 'C') {
            if (mode === 'SDK failure') throw new Error('private-error');
            if (mode === 'wrong model') report.digest = '2'.repeat(64);
            if (mode === 'wrong build') report.batch = { ...report.batch, build: '2'.repeat(64) };
            if (mode === 'wrong group') report.group = 'A';
            if (mode === 'invalid case') report.failures[0].id = 'private-name';
          }
          return report;
        },
        assert.fail,
        () => {}
      ),
      /^Error: Comparison interrupted during C$/
    );
    const data = read(files()[0]);
    assert.deepEqual(
      data.map(r => r.group ?? r.type),
      ['start', 'A', 'B', 'interrupted']
    );
    assert.equal(data.at(-1).phase, 'C');
    assert.doesNotMatch(JSON.stringify(data), /private-|"decision"/);
  });
}
