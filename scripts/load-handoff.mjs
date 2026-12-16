import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { outcomeAtDeadline, percentile } from '../apps/eval/src/metrics.ts';
import { queueSignals, quotaSample, resourceSample } from './load-samples.mjs';
import { controlPath, validateNotices } from './load-split.mjs';

async function until(check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  do {
    if (check()) return;
    await delay(100);
  } while (Date.now() < deadline);
  throw Error('handoff timed out');
}

// Keep the browser origin stable while two local APIs share the same isolated database.
// Forward streams without buffering or retrying. Never read, log or replay request bodies.
export async function localRouter(primary, leaving, controller) {
  const sent = [0, 0];
  const streams = [new Map(), new Map()];
  const endpoints = [primary, leaving];
  let nextStream = 0,
    nextSend = 0;
  let drainAt, baseline, displaced, recovery;
  function checkpoint(notices, versions, round) {
    const clients = validateNotices(notices, round);
    const active = streams.map(group => [...group.values()]);
    assert.deepEqual(
      active.map(group => group.length),
      round === 5 ? [5, 5] : [10, 0],
      'active subscriptions'
    );
    const live = new Map(active.flat().map(stream => [stream.id, stream]));
    assert.equal(live.size, 10, 'expected ten distinct subscriptions');
    for (const [id, client] of clients) {
      assert.ok(live.has(id), 'missing active browser connection');
      assert.equal(client.revision, versions[id], 'notification did not reach the committed revision');
    }
    return { clients, live };
  }
  const server = createServer((req, res) => {
    if (controller && req.url.startsWith(controlPath)) return controller.handle(req, res);
    if (req.headers['x-ember-lab'] !== undefined || (!req.url.startsWith('/api/') && req.url !== '/health/live'))
      return res.writeHead(404).end();
    const submit = req.method === 'POST' && req.url.endsWith('/turns');
    const subscribe = req.method === 'GET' && /^\/api\/chat\/conversations\/([a-f0-9-]+)\/events$/.exec(req.url);
    const switching = drainAt !== undefined;
    const index = switching ? 0 : subscribe ? nextStream++ % 2 : submit ? nextSend++ % 2 : 0;
    const upstream = request(
      { host: '127.0.0.1', port: endpoints[index].port, path: req.url, method: req.method, headers: req.headers },
      reply => {
        if (submit && reply.statusCode === 202) sent[index]++;
        if (
          subscribe &&
          reply.statusCode === 200 &&
          reply.headers['content-type']?.split(';')[0] === 'text/event-stream' &&
          !res.destroyed
        ) {
          // Track each live response independently. A delayed close on an old
          // request must never erase a newer connection for the same session.
          streams[index].set(res, { id: subscribe[1], headerMs: switching ? Date.now() - drainAt : null });
          res.once('close', () => streams[index].delete(res));
        }
        res.writeHead(reply.statusCode, reply.headers);
        reply.on('error', () => res.destroy());
        reply.pipe(res);
      }
    );
    upstream.on('error', () => {
      if (res.headersSent) res.destroy();
      else res.writeHead(502).end();
    });
    req.on('error', () => upstream.destroy());
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(controller?.port ?? 0, '127.0.0.1', resolve)
  );
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    drain(notices, versions) {
      assert.deepEqual(sent, [30, 30]);
      baseline = checkpoint(notices, versions, 5).clients;
      displaced = [...streams[1].values()].map(s => s.id);
      drainAt = Date.now();
      return { sentAtDrain: [...sent], subscriptionsAtDrain: streams.map(s => s.size) };
    },
    confirm(notices, versions) {
      const { clients, live } = checkpoint(notices, versions, 10);
      for (const [id, client] of clients) {
        const before = baseline.get(id);
        assert.ok(before && client.revision > before.revision, 'missing post-drain change');
        assert.ok(client.opens >= before.opens, 'invalid browser open count');
      }
      for (const id of displaced) {
        assert.ok(live.get(id).headerMs !== null, 'no post-drain response');
        assert.ok(clients.get(id).opens > baseline.get(id).opens, 'browser did not reopen displaced stream');
      }
      recovery = {
        subscriptionsRecovered: displaced.length,
        subscriptionsRecoveredMs: Math.max(...displaced.map(id => live.get(id).headerMs)),
        revisionsConfirmed: clients.size,
        firstNewChangeMs: Math.max(...displaced.map(id => clients.get(id).changedMs))
      };
    },
    results() {
      assert.ok(recovery, 'missing notification recovery evidence');
      return { sent, ...recovery };
    },
    close() {
      server.close();
      server.closeAllConnections();
    }
  };
}

export async function handoff({ start, docker, compose, psql, api, options, build, worker, quota, controller }) {
  const watcher = compose('run', '-d', '--no-deps', 'queue-watch');
  const leaving = await start('api', options, 'leaving-api');
  const leavingWorker = await start('worker', [], 'leaving-worker');
  const retired = [leaving.id, leavingWorker.id];
  for (const id of [...retired, watcher]) assert.equal(docker(['inspect', '--format', '{{.Image}}', id]), build);
  const router = await localRouter(api, leaving, controller);
  const versions = () =>
    JSON.parse(psql('select json_object_agg(id, revision) from conversations where revoked_at is null'));
  const queue = () => JSON.parse(psql('select queue_health()'));
  const stats = {};
  function usage(id, cpus, MiB) {
    const files = ['cpu.max', 'memory.max', 'memory.swap.max', 'memory.peak', 'memory.events', 'cpu.stat'];
    const output = docker(['exec', id, 'cat', ...files.map(file => `/sys/fs/cgroup/${file}`)]);
    return quotaSample(output, cpus, MiB);
  }
  // The normal load sampler follows the surviving services. Sample the outgoing
  // pair only until the drain, so a stopped container cannot appear as idle.
  const outgoing = [];
  let sampling = true,
    samplingError;
  const monitor = (async () => {
    while (sampling) {
      const { stdout } = await promisify(execFile)('docker', [
        'stats',
        '--no-stream',
        '--format',
        '{{.Name}} {{.CPUPerc}} {{.MemUsage}}',
        ...retired
      ]);
      outgoing.push(resourceSample(stdout, retired));
    }
  })().catch(error => {
    samplingError = error;
  });
  let stopping,
    stoppedError,
    paused = false,
    drainTime;
  return {
    router,
    async afterRound(n, notices) {
      if (n === 5) {
        sampling = false;
        await monitor;
        if (samplingError) throw samplingError;
        assert.ok(outgoing.length > 0);
        if (quota) {
          stats.limits = {
            leavingApi: usage(leaving.id, quota.api, 256),
            leavingWorker: usage(leavingWorker.id, quota.worker, 384)
          };
        }
        stats.outgoingPeaks = ['api', 'worker'].map((service, i) => ({
          service,
          samples: outgoing.length,
          cpu: Math.max(...outgoing.map(row => row[i].cpu)),
          MiB: Math.max(...outgoing.map(row => row[i].memoryMiB))
        }));
        Object.assign(stats, router.drain(notices, versions()));
        drainTime = Date.now();
        stopping = promisify(execFile)('docker', ['stop', ...retired], { timeout: 15000 })
          .then(() => {
            stats.stopMs = Date.now() - drainTime;
          })
          .catch(error => {
            stoppedError = error;
          });
      }
      if (n === 10) {
        await stopping;
        if (stoppedError) throw stoppedError;
        for (const id of retired)
          assert.equal(docker(['inspect', '--format', '{{.State.Status}} {{.State.ExitCode}}', id]), 'exited 0');
        router.confirm(notices, versions());
        await until(() => psql("select count(*) from outbox where state='done'") === '110');
        docker(['pause', worker]);
        paused = true;
      }
      if (n === 15) {
        await until(() => queueSignals(watcher).at(-1)?.active === 'backlog');
        assert.equal(docker(['inspect', '--format', '{{.State.Paused}}', worker]), 'true');
        stats.backlog = queue();
        assert.equal(stats.backlog.waiting, 50);
        const resume = Date.now();
        docker(['unpause', worker]);
        paused = false;
        await until(() => queue().waiting === 0);
        stats.drainMs = Date.now() - resume;
        await until(() => queueSignals(worker).at(-1)?.active === '' && queueSignals(watcher).at(-1)?.active === '');
        stats.independentAlerts = queueSignals(watcher);
        assert.deepEqual(
          stats.independentAlerts.map(row => row.active),
          ['', 'backlog', '']
        );
        const triggered = stats.independentAlerts[1];
        assert.ok(triggered.waiting >= 5 && triggered.oldest >= 3);
        stats.alerts = queueSignals(worker);
        assert.ok(stats.alerts.some(row => row.active.includes('backlog') && row.waiting >= 5 && row.oldest >= 3));
      }
    },
    finish(rows) {
      if (quota)
        Object.assign(stats.limits, {
          api: usage(api.id, quota.api, 256),
          worker: usage(worker, quota.worker, 384),
          postgres: usage(compose('ps', '-q', 'postgres'), 1, 512),
          mock: usage(compose('ps', '-q', 'mock'), 0.5, 192),
          watcher: usage(watcher, 0.25, 192)
        });
      const use = router.results();
      assert.equal(use.sent[1], stats.sentAtDrain[1]);
      assert.equal(use.sent[0] + use.sent[1], 210);
      const phases = ['two', 'handoff', 'paused', 'recovered'].map((name, i) => {
        const batch = rows.slice(i * 50, i * 50 + 50);
        const durations = batch.filter(r => outcomeAtDeadline(r) === 'normal').map(r => r.elapsed);
        return {
          name,
          sent: batch.length,
          normal: durations.length,
          p95: percentile(durations, 0.95),
          max: durations.length ? Math.max(...durations) : null
        };
      });
      const firstRound = rows
        .slice(50, 60)
        .filter(r => outcomeAtDeadline(r) === 'normal')
        .map(r => r.start + r.elapsed - drainTime);
      return {
        ...stats,
        ...use,
        firstRoundVisibleMs: !controller && firstRound.length === 10 ? Math.max(...firstRound) : null,
        phases
      };
    },
    async close() {
      sampling = false;
      router.close();
      if (paused) docker(['unpause', worker]);
      await Promise.all([stopping, monitor]);
    }
  };
}
