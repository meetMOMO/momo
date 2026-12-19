import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cp, lstat, readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { json, text } from 'node:stream/consumers';
import { isolatedTrial } from '../dist/letta.js';
import { prepareProvider } from '../dist/letta-config.js';
import { respond } from './letta-loopback.ts';

const markers = ['夏雨', '摄影', '跑步', '小舟', '画画'];
const contains = (data: Buffer | string) => markers.filter(value => data.includes(value));
const missing = (path: string) => assert.rejects(lstat(path), { code: 'ENOENT' });
const duplicate = (from: string, to: string) =>
  cp(from, to, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true });

async function inventory(root: string) {
  const digest = createHash('sha256');
  for (const name of (await readdir(root, { recursive: true })).sort()) {
    const path = join(root, name);
    const info = await lstat(path);
    if (info.isDirectory()) continue;
    assert.ok(info.isFile(), 'Unexpected snapshot entry');
    digest.update(JSON.stringify([name, info.size])).update(await readFile(path));
  }
  return digest.digest('hex');
}

// Inspect the offline store, including objects that are no longer at HEAD.
// Positive controls are required before any cleanup can count as successful.
async function inspect(root: string, main: string) {
  assert.match(main, /^agent-local-[a-f0-9-]+$/);
  const memory = join(root, 'store', 'memfs', main, 'memory');
  const profile = contains(await readFile(join(memory, 'human.md')));
  const history = contains(
    execFileSync('git', ['cat-file', '--batch-all-objects', '--batch'], {
      cwd: memory,
      env: { PATH: process.env.PATH, HOME: join(root, 'home'), GIT_CONFIG_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: root }
    })
  );
  const transcripts = [];
  for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name);
    if (/\.log($|\.)|\/logs\//.test(path)) assert.deepEqual(contains(await readFile(path)), []);
    if (path.startsWith(join(root, 'store', 'conversations') + '/')) {
      const hits = contains(await readFile(path));
      if (hits.length) transcripts.push(hits);
    }
  }
  return { profile, history, transcripts };
}

async function invoke(cwd: string, env: NodeJS.ProcessEnv, request) {
  const guard = new URL('./loopback-only.ts', import.meta.url);
  const child = fork(new URL('./projection-client.ts', import.meta.url), [], {
    cwd,
    env: { ...env, NODE_OPTIONS: '--import=' + guard },
    execArgv: [],
    timeout: 60000,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  let reply;
  child.on('message', value => {
    reply = value;
  });
  const done = Promise.all([once(child, 'close'), text(child.stdout), text(child.stderr)]);
  child.send(request);
  const [[code], out, err] = await done;
  assert.deepEqual(contains(out + err), []);
  assert.ok(code === 0 && reply, 'SDK phase failed: ' + request.op);
  return reply;
}

// A private SDK home per account and revision. Revocation drops the complete
// generation, including settings and logs, before another can be created.
async function replica(source, projection, run) {
  const other = projection.user === source.peer.user;
  const check = async () => {
    if (!projection.entries.length || !(await source.current(projection.version, other)))
      throw new Error('Stale projection');
  };
  await check();
  const rendered = await source.render(projection);
  const expected = contains(rendered);
  assert.ok(expected.length);
  let root;
  const result = await isolatedTrial(async (cwd, env) => {
    root = env.TMPDIR;
    const requests = [];
    const model = 'gpt-5.4';
    let duringRequest: (() => Promise<void>) | undefined;
    let serverError: unknown;
    const server = createServer(async (req, res) => {
      try {
        const body: any = await json(req);
        assert.equal(body.model, model);
        const prompt = JSON.stringify(body);
        requests.push({
          markers: contains(prompt),
          version: prompt.includes(projection.version.slice(0, 12)),
          account: prompt.includes(projection.user)
        });
        await duringRequest?.();
        respond(res, model, 'OK');
      } catch (error) {
        serverError = error;
        res.writeHead(400, { 'x-should-retry': 'false' });
        res.end();
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const port = (server.address() as import('node:net').AddressInfo).port;
      const isolated = await prepareProvider(env, {
        baseURL: 'http://127.0.0.1:' + port + '/v1',
        key: 'sk-test-only',
        model,
        runs: 1
      });
      const call = async request => invoke(cwd, isolated, request);
      async function authorized(request, n: number) {
        await check();
        const before = requests.length;
        const result = await call(request);
        if (serverError) throw serverError;
        assert.deepEqual(requests.slice(before), Array(n).fill({ markers: expected, version: true, account: false }));
        await check();
        return result;
      }
      const ids = await authorized({ op: 'seed', text: rendered }, 2);
      const inspectHere = () => inspect(root, ids.main);
      const initial = await inspectHere();
      assert.deepEqual(initial.profile, expected);
      assert.deepEqual(initial.history, expected);
      assert.ok(initial.transcripts.length >= 2, 'Both SDK conversations must be present');
      for (const hits of initial.transcripts) assert.deepEqual(hits, expected);
      const read = async (onRequest?: () => Promise<void>) => {
        duringRequest = onRequest;
        try {
          return await authorized({ op: 'read', main: ids.main }, 1);
        } finally {
          duringRequest = undefined;
        }
      };
      const history = async () => {
        await authorized({ op: 'history', main: ids.main, text: rendered }, 0);
        const revised = await inspectHere();
        assert.deepEqual(revised.profile, []);
        assert.deepEqual(revised.history, expected);
      };
      const cleanup = async () => {
        const before = requests.length;
        const result = await call({ op: 'delete', ...ids });
        assert.equal(result.remaining, 0);
        assert.equal(requests.length, before);
        const residual = await inspectHere();
        assert.deepEqual(residual.transcripts, []);
        assert.deepEqual(residual.history, expected);
      };
      return await run({ read, history, cleanup, root, main: ids.main });
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });
  await missing(root);
  return result;
}

export async function projectionStores(source) {
  await replica(source, source.peer, async peer => {
    let snapshot: string;
    const digest = await isolatedTrial(async cwd => {
      snapshot = join(cwd, 'offline');
      let saved;
      const partial = await replica(source, source.mine, async original => {
        await duplicate(original.root, snapshot);
        saved = { digest: await inventory(snapshot), main: original.main };
        const copy = await inspect(snapshot, original.main);
        assert.deepEqual(copy.profile, ['夏雨', '摄影', '跑步']);
        assert.deepEqual(copy.history, copy.profile);
        await original.history();
        const after = await source.erase('name');
        await assert.rejects(original.read(), /Stale projection/);
        await original.cleanup();
        return after;
      });
      // Never start the SDK on restored bytes. Check the archived version
      // against the live authority, then discard the whole offline copy.
      async function quarantine() {
        let path: string;
        await isolatedTrial(async isolated => {
          path = join(isolated, 'restored');
          await duplicate(snapshot, path);
          assert.equal(await inventory(path), saved.digest);
          const stale = await inspect(path, saved.main);
          assert.deepEqual(stale.history, ['夏雨', '摄影', '跑步']);
          assert.ok(stale.transcripts.length >= 2);
          assert.equal(await source.current(source.mine.version), false);
        });
        await missing(path);
      }
      await peer.read();
      const restored = await source.recover('name', partial);
      await quarantine();
      await assert.rejects(
        replica(source, source.mine, () => assert.fail()),
        /Stale projection/
      );
      const erased = await replica(source, restored, async rebuilt => {
        // Revoke while an authorized SDK request is already at the responder.
        // The reply must fail the post-generation authorization check.
        let after;
        await assert.rejects(
          rebuilt.read(async () => {
            after = await source.erase('all');
          }),
          /Stale projection/
        );
        assert.ok(after);
        await assert.rejects(rebuilt.read(), /Stale projection/);
        await rebuilt.cleanup();
        return after;
      });
      const empty = await source.recover('all', erased);
      await quarantine();
      for (const old of [source.mine, restored, empty])
        await assert.rejects(
          replica(source, old, () => assert.fail()),
          /Stale projection/
        );
      return saved.digest;
    });
    await missing(snapshot);
    await source.closeReceipts(digest);
    await peer.read();
  });
}
