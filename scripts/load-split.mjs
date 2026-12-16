import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// A prearranged private forwarding path may connect the two loopback ports.
// No external hosts, credentials or Docker commands are accepted from the client.
export const controlPath = '/__ember_handoff/';
const site = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;

// The reviewed scope stores the full hex ID. Docker inspect prefixes it with sha256:.
export function candidateBuild(value) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^(?:sha256:)?[a-f0-9]{64}$/.test(value))
    throw Error('EMBER_LAB_BUILD 需要完整的候选镜像 SHA256');
  return `sha256:${value.slice(-64)}`;
}

export function splitConfig(env) {
  const { EMBER_LAB_PORT: port, EMBER_LAB_KEY: key, EMBER_LAB_SITE: location } = env;
  if (
    typeof port !== 'string' ||
    !/^[1-9]\d{3,4}$/.test(port) ||
    Number(port) < 1024 ||
    Number(port) > 65535 ||
    typeof key !== 'string' ||
    !/^[a-f0-9]{64}$/.test(key) ||
    typeof location !== 'string' ||
    !site.test(location)
  )
    throw Error('分机演练需要本地端口、临时 64 位十六进制校验值及站点代号');
  const hash = file =>
    createHash('sha256')
      .update(readFileSync(new URL(file, import.meta.url)))
      .digest('hex');
  return {
    port: Number(port),
    key,
    location,
    expectedBuild: candidateBuild(env.EMBER_LAB_BUILD),
    web: hash('../apps/web/src/chat.tsx'),
    bench: hash('../apps/web/bench/run.mjs')
  };
}

// The remote browser owns the end-to-end clock. Reject mixed sessions and never
// subtract its wall clock from the API host's or database's wall clock.
function onlyFields(value, fields) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  assert.ok(Object.keys(value).every(name => fields.includes(name)));
}

export function validateNotices(notices, round) {
  assert.ok(Array.isArray(notices) && notices.length === 10, 'missing subscriptions');
  const sessions = new Map();
  for (const row of notices) {
    onlyFields(row, ['id', 'revision', 'opens', 'changedMs']);
    assert.ok(typeof row.id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.id));
    assert.ok(!sessions.has(row.id), 'duplicate subscription');
    assert.ok(Number.isSafeInteger(row.revision) && row.revision >= 0);
    assert.ok(Number.isSafeInteger(row.opens) && row.opens > 0);
    if (round === 5) assert.equal(row.changedMs, null);
    else assert.ok(Number.isSafeInteger(row.changedMs) && row.changedMs >= 0, 'no later notification');
    sessions.set(row.id, row);
  }
  return sessions;
}

export function validateClient(data) {
  onlyFields(data, ['rows', 'client']);
  const { rows, client } = data;
  assert.ok(Array.isArray(client) && client.length === 30 && client.every(t => Number.isFinite(t) && t >= 0));
  assert.ok(Array.isArray(rows) && rows.length === 200);
  const ids = new Set();
  const replies = new Set();
  for (const [i, row] of rows.entries()) {
    onlyFields(row, ['id', 'reply', 'outcome', 'elapsed', 'length', 'late']);
    assert.ok(
      typeof row.id === 'string' &&
        /^memory-\d-\d{1,2}$/.test(row.id) &&
        row.id.split('-')[2] === String(Math.floor(i / 10) + 1) &&
        !ids.has(row.id)
    );
    ids.add(row.id);
    assert.ok(Number.isSafeInteger(row.elapsed) && row.elapsed >= 0);
    assert.ok(['normal', 'fallback', 'failed', 'timeout'].includes(row.outcome));
    assert.ok(row.late === undefined || typeof row.late === 'boolean');
    if (row.outcome === 'normal' || row.outcome === 'fallback') {
      assert.ok(
        typeof row.reply === 'string' &&
          /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.reply) &&
          !replies.has(row.reply)
      );
      assert.ok(Number.isSafeInteger(row.length) && row.length >= 0);
      replies.add(row.reply);
    } else assert.ok(row.reply === undefined && row.length === undefined);
  }
}

export function splitController(config, build, timeout = 300000) {
  if (config.expectedBuild) assert.equal(build, config.expectedBuild, '服务端镜像与指定候选构建不符');
  const steps = ['start', '5', '10', '15', 'finish'];
  let onRound,
    pending,
    resolve,
    reject,
    busy = false,
    index = 0,
    clientSite,
    clientBuild;
  return {
    port: config.port,
    wait(callback) {
      onRound = callback;
      const timer = setTimeout(() => reject(Error('分机演练超时，结束临时项目')), timeout);
      return new Promise((ok, fail) => {
        resolve = ok;
        reject = fail;
      }).finally(async () => {
        clearTimeout(timer);
        onRound = undefined;
        // A timeout during a phase must not let the worker pause after cleanup.
        await pending?.catch(() => {});
      });
    },
    async handle(req, res) {
      if (
        !req.url.startsWith(controlPath) ||
        req.method !== 'POST' ||
        req.headers['x-ember-lab'] !== config.key ||
        req.headers['content-type'] !== 'application/json'
      )
        return res.writeHead(403).end();
      const step = req.url.slice(controlPath.length);
      if (!onRound || busy || (step !== steps[index] && step !== 'abort')) return res.writeHead(409).end();
      busy = true;
      res.once('close', () => {
        if (!res.writableFinished) reject(Error('分机演练控制连接中断'));
      });
      try {
        const length = Number(req.headers['content-length']);
        assert.ok(Number.isSafeInteger(length) && length > 0 && length <= 65536);
        const parts = [];
        for await (const chunk of req) parts.push(chunk);
        if (!onRound) return res.writeHead(409).end();
        const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (step === 'abort') throw Error('client stopped');
        if (step === 'start') {
          onlyFields(body, ['location', 'web', 'bench', 'expectedBuild']);
          clientBuild = candidateBuild(body.expectedBuild);
          if (clientBuild) assert.equal(build, clientBuild);
          assert.ok(
            typeof body.location === 'string' &&
              site.test(body.location) &&
              body.web === config.web &&
              body.bench === config.bench
          );
          clientSite = body.location;
        } else if (step === 'finish') {
          validateClient(body);
          const sites = {
            client: clientSite,
            server: config.location,
            ...(clientBuild && { clientExpectedBuild: clientBuild }),
            webChatSHA256: config.web,
            benchSHA256: config.bench
          };
          res.end(JSON.stringify({ build }), () => resolve({ rows: body.rows, client: body.client, sites }));
          index++;
          return;
        } else {
          onlyFields(body, step === '15' ? [] : ['notices']);
          if (step !== '15') validateNotices(body.notices, Number(step));
          pending = onRound(Number(step), body.notices);
          await pending;
        }
        index++;
        res.end(JSON.stringify({ build }));
      } catch {
        res.writeHead(400).end();
        reject(Error(`分机演练未通过，阶段 ${steps[index]}`));
      } finally {
        busy = false;
      }
    }
  };
}
