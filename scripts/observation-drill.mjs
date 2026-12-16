// Real observer and database, isolated from all running observation batches.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { observationProject, observationReport } from './observation-report.mjs';
import { root } from './workspace.mjs';

const batch = `drill-${randomUUID().slice(0, 32)}`;
const project = observationProject(batch);
const image = process.argv[2] ?? 'aiao-ember:dev';
const build = execFileSync('docker', ['image', 'inspect', '--format', '{{.Id}}', image], { encoding: 'utf8' }).trim();
const compose = (...args) =>
  execFileSync('docker', ['compose', '-p', project, '-f', 'compose.yaml', '-f', 'compose.observation.yaml', ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, OBSERVATION_BUILD: build },
    stdio: ['pipe', 'pipe', 'inherit'],
    timeout: 60000
  }).trim();
try {
  compose('up', '--no-build', '-d', '--wait', 'api', 'worker');
  compose('stop', 'worker');
  compose('up', '--no-build', '--no-deps', '-d', 'observer');
  // Drive the observer's single real event. The first failed claim is retried
  // after its normal backoff. Two short leases then expire before completion.
  compose(
    'run',
    '--no-deps',
    '--rm',
    '-T',
    'worker',
    'node',
    '--input-type=module',
    '-e',
    `
    import assert from 'node:assert/strict';
    import {setTimeout as wait} from 'node:timers/promises';
    import {connect, failJob, processJob, takeJob} from './packages/database/dist/index.js';
    const db = connect();
    try {
      let job;
      for(let i=0; !job && i<50; i++){ job=await takeJob(db); if(!job) await wait(100); }
      assert.equal(job.claim_no,1);
      assert.equal(await failJob(db,job),true);
      await wait(1100);
      job=await takeJob(db,25,job.id);
      assert.equal(job.claim_no,2);
      await wait(60);
      const aborted = new Error('roll back test');
      await assert.rejects(db.transaction(async tx=>{
        assert.equal((await takeJob(tx,10000,job.id)).claim_no,3);
        throw aborted;
      }), e=>e===aborted);
      job=await takeJob(db,25,job.id);
      assert.equal(job.claim_no,3);
      await wait(60);
      job=await takeJob(db,20000,job.id);
      assert.equal(job.claim_no,4);
      assert.equal(await processJob(db,job,new Date()),true);
    } finally {await db.$client.end();}
  `
  );
  let records;
  for (let i = 0; i < 20; i++) {
    records = compose('exec', '-T', 'observer', 'cat', '/tmp/ember-samples.jsonl').split('\n').map(JSON.parse);
    if (records.some(r => r.type === 'sample')) break;
    await wait(250);
  }
  const report = observationReport(records);
  assert.deepEqual(report.issues, []);
  assert.equal(report.build, build);
  assert.equal(report.window.successfulSamples, 1);
  assert.deepEqual(report.days[0].delta, { events: 1, completed: 1, reclaimed: 1 });
  assert.equal(report.days[0].expiredPeak, 0);
  assert.deepEqual(report.days[0].repeatClaims, { requeued: 1, expiredLease: 2, unknown: 0 });
  assert.equal(report.claimHistory.status, 'recorded');
  assert.equal(report.complete, false);
  for (const entry of report.last.claims.entries) assert.deepEqual(Object.keys(entry).sort(), ['kind', 'time']);

  // Recreate from the saved volumes with no build hint. The next slot is an
  // hour away, so a restart must preserve the existing sample and charges.
  const env = { ...process.env };
  delete env.OBSERVATION_BUILD;
  const observe = command =>
    execFileSync(process.execPath, ['scripts/observe.mjs', command, batch], {
      cwd: root,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      timeout: 60000
    });
  observe('stop');
  observe('start');
  const resumed = JSON.parse(observe('report'));
  for (const key of ['build', 'start', 'end', 'last', 'claimHistory']) assert.deepEqual(resumed[key], report[key]);
  assert.equal(resumed.boots, 2);
  assert.equal(resumed.window.successfulSamples, 1);
  assert.equal(resumed.days[0].restarts.length, 1);
  assert.deepEqual(resumed.issues, []);
  assert.equal(resumed.complete, false);
  const ledger = compose(
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'postgres',
    '-d',
    'ember',
    '-XAt',
    '-c',
    `select count(*),sum(claim_no),count(*) filter (where state='done') from outbox;
     select count(*) from observation.repeat_claims;
     select sum(units) from daily_usage where scope='total'`
  );
  assert.equal(ledger, '1|4|1\n3\n3');
  console.log(
    JSON.stringify({ build, claimHistory: resumed.claimHistory, day: resumed.days[0], complete: resumed.complete })
  );
} finally {
  compose('down', '-v', '--remove-orphans');
}
