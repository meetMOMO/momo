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

// SDK conversation files that still hold a marker. Every reply must leave none.
async function transcripts(root: string) {
  const found = [];
  for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name);
    if (path.startsWith(join(root, 'store', 'conversations') + '/')) {
      const hits = contains(await readFile(path));
      if (hits.length) found.push(hits);
    }
  }
  return found;
}

type Receipt = { agentId: string; conversationId: string | null; state: 'cleaned' | 'failed' };

// One receipt per reply. Online deletion cannot close while any reply is uncleaned.
class Ledger {
  readonly receipts = new Map<string, Receipt>();
  record(list: Receipt[]) {
    for (const receipt of list) this.receipts.set(receipt.agentId, receipt);
  }
  open() {
    return [...this.receipts.values()].filter(receipt => receipt.state !== 'cleaned');
  }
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
  for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name);
    if (/\.log($|\.)|\/logs\//.test(path)) assert.deepEqual(contains(await readFile(path)), []);
  }
  return { profile, history, transcripts: await transcripts(root) };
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
async function replica(source, ledger: Ledger, projection, run) {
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
      // Every reply, including one that fails authorization afterwards, is followed by a
      // cleanup receipt and no SDK conversation file holding a marker.
      async function authorized(request, n: number) {
        await check();
        const before = requests.length;
        const result = await call(request);
        if (serverError) throw serverError;
        assert.deepEqual(requests.slice(before), Array(n).fill({ markers: expected, version: true, account: false }));
        assert.equal(result.receipts.length, n);
        ledger.record(result.receipts);
        for (const receipt of result.receipts) assert.equal(receipt.state, 'cleaned');
        assert.deepEqual(await transcripts(root), [], 'A reply left its session behind');
        await check();
        return result;
      }
      const ids = await authorized({ op: 'seed', text: rendered }, 2);
      assert.notEqual(ids.receipts[0].agentId, ids.receipts[1].agentId);
      const inspectHere = () => inspect(root, ids.main);
      const initial = await inspectHere();
      assert.deepEqual(initial.profile, expected);
      assert.deepEqual(initial.history, expected);
      assert.deepEqual(initial.transcripts, []);
      const read = async (onRequest?: () => Promise<void>) => {
        duringRequest = onRequest;
        try {
          return await authorized({ op: 'reply', text: rendered }, 1);
        } finally {
          duringRequest = undefined;
        }
      };
      // Positive control: a reply whose delete call fails leaves its session on disk and an
      // open receipt, so the scan above can fail and the ledger can block closure.
      const unclean = async () => {
        await check();
        const before = requests.length;
        const result = await call({ op: 'reply', text: rendered, fault: true });
        if (serverError) throw serverError;
        assert.deepEqual(requests.slice(before), [{ markers: expected, version: true, account: false }]);
        assert.deepEqual(
          result.receipts.map(receipt => receipt.state),
          ['failed']
        );
        ledger.record(result.receipts);
        const left = await transcripts(root);
        assert.ok(left.length >= 1);
        for (const hits of left) assert.deepEqual(hits, expected);
      };
      const repair = async () => {
        for (const receipt of ledger.open()) {
          const { receipt: repaired } = await call({ op: 'repair', ...receipt });
          assert.equal(repaired.state, 'cleaned');
          ledger.record([repaired]);
        }
        assert.deepEqual(ledger.open(), []);
        assert.deepEqual(await transcripts(root), []);
      };
      const history = async () => {
        await authorized({ op: 'history', main: ids.main, text: rendered }, 0);
        const revised = await inspectHere();
        assert.deepEqual(revised.profile, []);
        assert.deepEqual(revised.history, expected);
      };
      const cleanup = async () => {
        // Final sweep. Replies already cleaned themselves; nothing may be left to delete.
        const before = requests.length;
        const result = await call({ op: 'sweep' });
        assert.equal(result.remaining, 0);
        assert.equal(requests.length, before);
        assert.deepEqual(ledger.open(), []);
        const residual = await inspectHere();
        assert.deepEqual(residual.transcripts, []);
        assert.deepEqual(residual.history, expected);
      };
      return await run({ read, unclean, repair, history, cleanup, root, main: ids.main });
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });
  await missing(root);
  return result;
}

export async function projectionStores(source) {
  const ledger = new Ledger();
  await replica(source, ledger, source.peer, async peer => {
    let snapshot: string;
    const digest = await isolatedTrial(async cwd => {
      snapshot = join(cwd, 'offline');
      let saved;
      const partial = await replica(source, ledger, source.mine, async original => {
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
          assert.deepEqual(stale.transcripts, []);
          assert.equal(await source.current(source.mine.version), false);
        });
        await missing(path);
      }
      await peer.read();
      const restored = await source.recover('name', partial);
      await quarantine();
      await assert.rejects(
        replica(source, ledger, source.mine, () => assert.fail()),
        /Stale projection/
      );
      const erased = await replica(source, ledger, restored, async rebuilt => {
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
          replica(source, ledger, old, () => assert.fail()),
          /Stale projection/
        );
      return saved.digest;
    });
    await missing(snapshot);
    // Online deletion may not close while a reply session is still uncleaned. Leave one
    // such session on the other account's replica, expect the close to be refused, then
    // repair it and close for real.
    await peer.unclean();
    assert.equal(ledger.open().length, 1);
    await source.closeReceipts(digest, { open: () => ledger.open().length, repair: peer.repair });
    assert.deepEqual(ledger.open(), []);
    await peer.read();
    // Two seeds per account generation (3), plus three authorized reads, one unclean reply and the final read.
    assert.equal(ledger.receipts.size, 10);
    await peer.cleanup();
  });
}
