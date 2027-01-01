// What postgres-lab.mjs asks of Docker, with programs that only write down how they were called. Needs no Docker.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';

test('011.2 · 中途按 Ctrl+C，临时数据库和里面的题目也一起删掉', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lab-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const called = join(folder, 'called');
  for (const program of ['docker', 'pnpm']) {
    const file = join(folder, program);
    // Like the real Docker, it reads what it is given. One that leaves earlier breaks the pipe on a fast machine.
    writeFileSync(file, `#!/bin/sh\ncat > /dev/null\necho "${program} $*" >> "${called}"\necho 127.0.0.1:5432\n`);
    chmodSync(file, 0o755);
  }
  const lab = new URL('./postgres-lab.mjs', import.meta.url).href;
  const script = `import { postgresLab } from '${lab}';
    await postgresLab('test', () => { console.log('running'); return new Promise(done => setTimeout(done, 60000)); });`;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    writeFileSync(called, '');
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, PATH: `${folder}:${process.env.PATH}` },
      stdio: ['ignore', 'pipe', 'inherit']
    });
    for await (const text of child.stdout) if (String(text).includes('running')) break;
    child.kill(signal);
    const [status] = await once(child, 'exit');
    assert.equal(status, 130);
    assert.match(
      readFileSync(called, 'utf8').trim().split('\n').at(-1),
      /^docker compose .* down -v --remove-orphans$/
    );
  }
});
