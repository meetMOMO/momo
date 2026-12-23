import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { root } from './workspace.mjs';

// Explicit local fault injection. Never run this as part of ordinary unit tests.
function postgres(action) {
  // `start --wait` needs Compose 5. `up --wait` also works on the older version of the GitHub runner.
  const args = action === 'stop' ? ['stop'] : ['up', '-d', '--no-recreate', '--wait'];
  execFileSync('docker', ['compose', ...args, 'postgres'], { cwd: root, stdio: 'inherit' });
}

async function check(ready) {
  for (const port of [4870, 4871]) {
    for (const path of ['live', 'ready']) {
      const response = await fetch(`http://127.0.0.1:${port}/health/${path}`, { signal: AbortSignal.timeout(5000) });
      const expected = path === 'live' || ready;
      console.log(`${port} ${path} ${response.status}`);
      assert.equal(response.status, expected ? 200 : 503);
      assert.deepEqual(await response.json(), { [path]: expected });
    }
  }
}

await check(true);
try {
  postgres('stop');
  await check(false);
} finally {
  postgres('start');
}
await check(true);
