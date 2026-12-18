import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { laboratory } from './lab.mjs';
import { cpuQuota, resourceSample } from './load-samples.mjs';
import { handoff } from './load-handoff.mjs';
import { clientProbe } from './client-probe.mjs';
import { candidateBuild, splitConfig, splitController } from './load-split.mjs';
import { runBrowser } from '../apps/web/bench/run.mjs';
import { report, percentile, outcomeAtDeadline } from '../apps/eval/dist/metrics.js';
import assert from 'node:assert/strict';
// Diagnostic round trips are outside the measured 200 sends and use no paid route.
async function diagnosticLinks(api, docker, remoteSamples) {
  const client = remoteSamples ?? (await clientProbe(api));
  const receivers = JSON.parse(
    docker(['exec', '-i', '-w', '/momo/apps/api', api.id, 'node', '--input-type=module'], {
      input: readFileSync(new URL('./receiver-latency.mjs', import.meta.url)),
      stdio: ['pipe', 'pipe', 'inherit']
    })
  );
  return Object.fromEntries(
    Object.entries({ client, ...receivers }).map(([leg, samples]) => {
      assert.equal(samples.length, 30);
      assert.ok(samples.every(n => Number.isFinite(n) && n >= 0));
      return [
        leg,
        {
          n: samples.length,
          p50: Number(percentile(samples, 0.5).toFixed(3)),
          p95: Number(percentile(samples, 0.95).toFixed(3))
        }
      ];
    })
  );
}
const mode = process.argv[2] ?? 'text';
assert.ok(['speech', 'text', 'memory', 'handoff'].includes(mode));
const speech = mode === 'speech';
const expectedBuild = candidateBuild(process.env.MOMO_LAB_BUILD);
const split = process.env.MOMO_LAB_PORT === undefined ? undefined : splitConfig(process.env);
if (split) {
  assert.equal(mode, 'handoff');
  delete process.env.MOMO_LAB_KEY;
}
const quota = mode === 'handoff' ? cpuQuota(process.env) : undefined;
const workerCount = mode === 'memory' ? Number(process.argv[3]) : mode === 'handoff' ? 1 : 0;
if (mode === 'memory') assert.ok([1, 2].includes(workerCount));

async function verifyJobs(psql, observations, handoffStats) {
  const since = Date.now();
  const query = `select json_build_object('events',count(*), 'once',count(*) filter(where o.state='done' and o.claim_no=1),
    'confirmed',count(*) filter(where f.state='confirmed'), 'replies',count(distinct t.reply_id))
    from outbox o join turns t on t.id=o.reference and t.user_id=o.user_id
    join memory_items f on f.kind='fact' and f.turn_id=t.id and f.user_id=t.user_id where o.operation='memory'`;
  let counts;
  do {
    counts = JSON.parse(psql(query));
    if (counts.once === 210) break;
    await delay(120);
  } while (Date.now() - since < 20000);
  assert.deepEqual(counts, { events: 210, once: 210, confirmed: 210, replies: 210 });
  assert.equal(psql("select count(*) from outbox where operation='memory'"), '210');
  const queues = observations.map(o => o.queue);
  if (handoffStats) queues.push(handoffStats.backlog, ...handoffStats.alerts, ...handoffStats.independentAlerts);
  return {
    ...counts,
    waitingPeak: Math.max(...queues.map(queue => queue.waiting)),
    oldestSeconds: Math.max(...queues.map(queue => queue.oldest)),
    finalCheckMs: Date.now() - since
  };
}
await laboratory(
  async ({ start, psql, docker, compose }) => {
    const options = [
      '-e',
      'MOMO_EVALUATION=isolated',
      '-e',
      'MOMO_GREETING=off',
      '-e',
      `MOMO_SPEECH=${speech ? 'synthetic' : 'off'}`
    ];
    const api = await start('api', options);
    const build = docker(['inspect', '--format', '{{.Image}}', api.id]);
    if (expectedBuild && !split) assert.equal(build, expectedBuild, '实测镜像与指定候选构建不符');
    const mock = compose('ps', '-q', 'mock');
    assert.equal(docker(['inspect', '--format', '{{.Image}}', mock]), build, '模拟服务与 API 构建不一致');
    const controller = split && splitController(split, build);
    const observations = [];
    let collecting = !speech;
    const ids = [api.id, compose('ps', '-q', 'postgres'), mock];
    const services = ['api', 'postgres', 'mock'];
    for (let n = 1; n <= workerCount; n++) {
      const label = `worker-${n}`;
      const worker = await start('worker', [], label);
      assert.equal(docker(['inspect', '--format', '{{.Image}}', worker.id]), build);
      services.push(label);
      ids.push(worker.id);
    }
    const names = ids.map(id => docker(['inspect', '--format', '{{.Name}}', id]).replace(/^\//, ''));
    const transition =
      mode === 'handoff'
        ? await handoff({ start, docker, compose, psql, api, options, build, worker: ids.at(-1), quota, controller })
        : undefined;
    let monitorError;
    const monitor = (async () => {
      while (collecting) {
        const { stdout } = await promisify(execFile)('docker', [
          'stats',
          '--no-stream',
          '--format',
          '{{.Name}} {{.CPUPerc}} {{.MemUsage}}',
          ...ids
        ]);
        const { connections, queue } = JSON.parse(
          psql(
            "select json_build_object('connections',count(*),'queue',queue_health()) from pg_stat_activity where datname='momo' and backend_type='client backend' and pid<>pg_backend_pid()"
          )
        );
        observations.push({ connections, queue, containers: resourceSample(stdout, names) });
      }
    })().catch(error => {
      monitorError = error;
    });
    const measurements = controller
      ? controller.wait(transition.afterRound)
      : runBrowser(transition?.router ?? api, transition ? 'memory' : mode, undefined, transition?.afterRound).then(
          rows => ({ rows })
        );
    if (controller) console.log(JSON.stringify({ event: 'waiting-for-client', port: split.port, build }));
    const { rows, sites, client } = await measurements.finally(async () => {
      collecting = false;
      await transition?.close();
      await monitor;
    });
    if (monitorError) throw monitorError;
    if (speech) {
      const stamps = JSON.parse(
        psql(
          `select json_object_agg(reply_id,extract(epoch from committed_at)*1000) from turns where reply_id is not null`
        )
      );
      const afterCommit = rows.map(row => Math.round(row.ready - stamps[row.reply]));
      const afterSend = rows.map(row => row.play);
      assert.ok(afterCommit.every(x => x >= 0));
      assert.equal(rows.filter(r => r.elapsed <= r.play).length, 30);
      assert.ok(percentile(afterCommit, 0.95) <= 3000 && percentile(afterSend, 0.95) <= 8000);
      console.log(
        JSON.stringify({
          build,
          expectedBuild,
          samples: rows.length,
          voice: 'cmn',
          afterCommitP95: percentile(afterCommit, 0.95),
          afterSendP95: percentile(afterSend, 0.95),
          textFirst: rows.filter(r => r.elapsed <= r.play).length
        })
      );
    } else {
      assert.ok(observations.length > 0);
      const handoffStats = transition?.finish(rows);
      const jobs = workerCount ? await verifyJobs(psql, observations, handoffStats) : undefined;
      const stats = report(rows, 10);
      const costs = psql(`select outcome,count(*),sum(amount) from call_attempts group by outcome`);
      const stamps = JSON.parse(
        psql(
          `select json_object_agg(reply_id,json_build_array(extract(epoch from received_at)*1000,extract(epoch from committed_at)*1000)) from turns where reply_id is not null`
        )
      );
      const visible = rows.filter(r => outcomeAtDeadline(r) === 'normal');
      if (controller) {
        const keys = JSON.parse(
          psql(`select json_object_agg(reply_id,split_part(input,' ',-1)) from turns where reply_id is not null`)
        );
        for (const row of rows)
          if (row.reply) assert.ok(keys[row.reply] === row.id, '浏览器的发送编号和已提交回复不匹配');
      }
      const p95 = fn => (visible.length ? Math.round(percentile(visible.map(fn), 0.95)) : null);
      const legs = {
        submit: controller ? null : p95(r => stamps[r.reply][0] - r.start),
        processing: p95(r => stamps[r.reply][1] - stamps[r.reply][0]),
        delivery: controller ? null : p95(r => r.start + r.elapsed - stamps[r.reply][1])
      };
      const peaks = services.map((service, i) => ({
        service,
        cpu: Math.max(...observations.map(o => o.containers[i].cpu)),
        MiB: Math.max(...observations.map(o => o.containers[i].memoryMiB))
      }));
      const connections = Math.max(...observations.map(o => o.connections));
      console.log(
        JSON.stringify({
          build,
          expectedBuild,
          sites,
          mode,
          workerCount,
          handoff: handoffStats,
          jobs,
          ...stats,
          costs,
          legs,
          peaks,
          connections,
          observations: observations.length,
          linksMs: await diagnosticLinks(api, docker, client)
        })
      );
      assert.equal(stats.sent, 200);
      assert.equal(stats.result, 'pass');
      if (workerCount) {
        assert.equal(costs, 'success|630|630');
        assert.equal(stats.outsideLength, 0);
      }
    }
    const logs = compose('logs', '--no-color', 'mock') + docker(['logs', api.id]);
    assert.doesNotMatch(logs, /这周有一件|天气很好|一起聊聊|很开心的事|最想和我分享/);
  },
  { speech, limited: !!quota }
);
