// The phone app's own code against the real server (MOMO-US-611, 612, 615), on a database of its own. The models are stand-ins,
// and only the screen, the microphone and the loudspeaker are missing.
//   pnpm test:mobile
import { execFileSync } from 'node:child_process';
import { postgresLab } from './postgres-lab.mjs';
import { root } from './workspace.mjs';

await postgresLab('mobile', async ({ address }) => {
  execFileSync(
    process.execPath,
    [
      '--test',
      '--test-concurrency=1',
      '--test-timeout=120000',
      'apps/mobile/tests/accounts.integration.ts',
      'apps/mobile/tests/server.integration.ts'
    ],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: `postgres://momo_api:local-api@${address}/momo`,
        TEST_WORKER_URL: `postgres://momo_worker:local-worker@${address}/momo`,
        // Only to open signup, which is a command on the server.
        TEST_OPERATOR_URL: `postgres://momo_migrate:local-migrate@${address}/momo`
      }
    }
  );
});
