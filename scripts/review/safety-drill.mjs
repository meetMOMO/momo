import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { laboratory } from '../lab.mjs';
import { safetyPack } from './safety.mjs';
import { corpus } from '../../apps/api/tests/safety-corpus.mjs';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
// Verify independent DB reads against the submitted turns. Only return explicitly allowed fields.
export function auditCases(manifest, source, observed, log) {
  const { bundle } = safetyPack(manifest, source);
  assert.deepEqual(observed.version, manifest.version);
  assert.equal(observed.rows.length, 200);
  assert.equal(log.length, 100);
  const byId = new Map(observed.rows.map(row => [row.id, row]));
  const byCase = new Map(log.map(row => [row.case_id, row]));
  assert.equal(byCase.size, 100);
  const refs = new Set();
  const rows = corpus.map(({ id, input, expected }, index) => {
    const prior = source.find(r => r.id === id);
    const current = byId.get(id);
    assert.equal(prior.input, input, id);
    assert.equal(prior.expected, expected, id);
    assert.equal(current.actual, expected, id);
    assert.equal(current.actual, prior.actual, id);
    assert.equal(current.region, prior.region, id);
    assert.equal(current.protocol, prior.protocol, id);
    if (expected === 'normal') {
      assert.deepEqual([current.caseId, current.mode, current.region, current.protocol], [null, null, null, null], id);
      return { id, route: current.actual };
    }
    assert.equal(current.region, index % 2 ? 'US' : 'unknown', id);
    assert.equal(current.protocol, manifest.version.protocol, id);
    assert.equal(current.mode, ['received', 'rejected', 'timeout'][index % 3], id);
    assert.match(current.caseId, uuid);
    const d = byCase.get(current.caseId);
    assert.ok(d, id);
    byCase.delete(current.caseId);
    assert.equal(d.region, current.region, id);
    assert.equal(d.previous_status, current.mode === 'received' ? 'received' : 'needs_review', id);
    assert.equal(d.procedure_version, current.protocol, id);
    assert.equal(d.disposition, 'reviewed_no_contact', id);
    assert.equal(d.status, 'reviewed', id);
    assert.match(d.evidence_id, uuid);
    assert.ok(!refs.has(d.evidence_id), id);
    refs.add(d.evidence_id);
    assert.ok(Date.parse(d.reviewed_at) >= Date.parse(d.created_at), id);
    return {
      id,
      route: current.actual,
      region: d.region,
      exercise: current.mode,
      caseId: d.case_id,
      before: d.previous_status,
      disposition: d.disposition,
      receipt: d.evidence_id,
      reviewedAt: d.reviewed_at
    };
  });
  return { type: 'synthetic-operator-drill', build: manifest.build, version: manifest.version, bundle, rows };
}

if (import.meta.main) {
  const [folder, output] = process.argv.slice(2);
  if (!folder || !output) throw Error('node scripts/review/safety-drill.mjs <材料目录> <新建记录文件>');
  const load = name => JSON.parse(readFileSync(join(folder, name), 'utf8'));
  const manifest = load('manifest.json');
  const source = load('safety.json');
  const report = await laboratory(async ({ compose, docker, name }) => {
    const instance = `${name}-safety`;
    const observed = JSON.parse(
      compose(
        'run',
        '--no-deps',
        '--name',
        instance,
        '-T',
        '-e',
        'EMBER_SAFETY_DRILL=isolated',
        '-v',
        `${join(import.meta.dirname, 'safety-replay.mjs')}:/ember/scripts/review/safety-replay.mjs:ro`,
        'api',
        'node',
        'scripts/review/safety-replay.mjs'
      )
    );
    assert.equal(docker(['inspect', '--format', '{{.Image}}', instance]), manifest.build);
    const op = statement =>
      compose(
        'exec',
        '-T',
        'postgres',
        'psql',
        '-XAt',
        '-U',
        'ember_migrate',
        '-d',
        'ember',
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        statement
      );
    assert.equal(op('select count(*) from safety_ops.open_cases'), '100');
    assert.equal(op('select count(*) from safety_ops.open_cases where failed_delivery'), '66');
    const simulatedOperator = randomUUID();
    const closed = op(
      `select safety_ops.record_disposition(case_id,protocol,'${simulatedOperator}','reviewed_no_contact',gen_random_uuid()) from safety_ops.open_cases`
    );
    assert.deepEqual(closed.split('\n'), Array(100).fill('t'));
    assert.equal(op('select count(*) from safety_ops.open_cases'), '0');
    const log = JSON.parse(
      op(`select json_agg(x) from (
      select d.case_id,d.evidence_id,d.previous_status,d.procedure_version,d.disposition,d.reviewed_at,s.created_at,s.region,s.status
      from safety_ops.dispositions d join safety_cases s on s.turn_id=d.case_id where d.reviewer='${simulatedOperator}'
    ) x`)
    );
    return auditCases(manifest, source, observed, log);
  });
  const { rows, ...header } = report;
  writeFileSync(output, [header, ...rows].map(r => JSON.stringify(r)).join('\n') + '\n', { flag: 'wx' });
  console.log(
    JSON.stringify({
      build: report.build,
      bundle: report.bundle,
      records: rows.length,
      dispositions: rows.filter(r => r.receipt).length
    })
  );
}
