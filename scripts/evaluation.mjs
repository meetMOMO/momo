import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { laboratory } from './lab.mjs';
import { runBrowser, withBrowser } from '../apps/web/bench/run.mjs';
import { report, percentile } from '../apps/eval/dist/metrics.js';
import assert from 'node:assert/strict';
// Diagnostic round trips are outside the measured 200 sends and use no paid route.
async function diagnosticLinks(api, docker) {
  const client = await withBrowser(api, async browser => {
    const page = await browser.newPage();
    const url = api.url + '/health/live';
    const warm = await page.goto(url);
    assert.equal(warm.status(), 200);
    return page.evaluate(async url => {
      const samples = [];
      for (let i = 0; i < 30; i++) {
        const start = performance.now();
        const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(3500) });
        if (!response.ok || !(await response.json()).live) throw Error('API not live');
        samples.push(performance.now() - start);
      }
      return samples;
    }, url);
  });
  const receivers = JSON.parse(
    docker(['exec', '-i', '-w', '/ember/apps/api', api.id, 'node', '--input-type=module'], {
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
const speech = process.argv[2] === 'speech';
await laboratory(
  async ({ start, psql, docker, compose }) => {
    const api = await start('api', [
      '-e',
      'EMBER_EVALUATION=isolated',
      '-e',
      'EMBER_GREETING=off',
      '-e',
      `EMBER_SPEECH=${speech ? 'synthetic' : 'off'}`
    ]);
    const build = docker(['inspect', '--format', '{{.Image}}', api.id]);
    const observations = [];
    let collecting = !speech;
    const ids = [api.id, compose('ps', '-q', 'postgres'), compose('ps', '-q', 'mock')];
    const monitor = (async () => {
      while (collecting) {
        const { stdout } = await promisify(execFile)('docker', [
          'stats',
          '--no-stream',
          '--format',
          '{{.CPUPerc}} {{.MemUsage}}',
          ...ids
        ]);
        const connections = Number(
          psql(
            "select count(*) from pg_stat_activity where datname='ember' and backend_type='client backend' and pid<>pg_backend_pid()"
          )
        );
        const containers = stdout
          .trim()
          .split('\n')
          .map(line => {
            const [cpu, memory] = line.split(' ');
            const unit = memory.replace(/^[0-9.]+/, '');
            return {
              cpu: parseFloat(cpu),
              memoryMiB: parseFloat(memory) * ({ GiB: 1024, MiB: 1, KiB: 1 / 1024, B: 1 / 1048576 }[unit] ?? 1)
            };
          });
        observations.push({ connections, containers });
      }
    })();
    const rows = await runBrowser(api, speech ? 'speech' : 'text').finally(async () => {
      collecting = false;
      await monitor;
    });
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
          samples: rows.length,
          voice: 'cmn',
          afterCommitP95: percentile(afterCommit, 0.95),
          afterSendP95: percentile(afterSend, 0.95),
          textFirst: rows.filter(r => r.elapsed <= r.play).length
        })
      );
    } else {
      const stats = report(rows, 10);
      const costs = psql(`select outcome,count(*),sum(amount) from call_attempts group by outcome`);
      const stamps = JSON.parse(
        psql(
          `select json_object_agg(reply_id,json_build_array(extract(epoch from received_at)*1000,extract(epoch from committed_at)*1000)) from turns where reply_id is not null`
        )
      );
      const visible = rows.filter(r => r.outcome === 'normal');
      const p95 = fn => Math.round(percentile(visible.map(fn), 0.95));
      const legs = {
        submit: p95(r => stamps[r.reply][0] - r.start),
        processing: p95(r => stamps[r.reply][1] - stamps[r.reply][0]),
        delivery: p95(r => r.start + r.elapsed - stamps[r.reply][1])
      };
      const peaks = ['api', 'postgres', 'mock'].map((service, i) => ({
        service,
        cpu: Math.max(...observations.map(o => o.containers[i].cpu)),
        MiB: Math.max(...observations.map(o => o.containers[i].memoryMiB))
      }));
      const connections = Math.max(...observations.map(o => o.connections));
      console.log(
        JSON.stringify({
          build,
          ...stats,
          costs,
          legs,
          peaks,
          connections,
          observations: observations.length,
          linksMs: await diagnosticLinks(api, docker)
        })
      );
      assert.equal(stats.sent, 200);
      assert.equal(stats.result, 'pass');
    }
    const logs = compose('logs', '--no-color', 'mock') + docker(['logs', api.id]);
    assert.doesNotMatch(logs, /这周有一件|天气很好|一起聊聊|很开心的事|最想和我分享/);
  },
  { speech }
);
