// The phone app's own code against the real server (MOMO-US-611, 612, 615), on a database of its own. The models are stand-ins,
// and only the screen, the microphone and the loudspeaker are missing.
//   pnpm test:mobile
//   pnpm test:mobile --bad-network   only 612 AC 8: ten sentences over a slow and lossy line. They are said in real time
//                                    and take about three minutes, so the usual run leaves them out.
import { execFileSync } from 'node:child_process';
import { postgresLab } from './postgres-lab.mjs';
import { root } from './workspace.mjs';

const badNetwork = process.argv.includes('--bad-network');
await postgresLab('mobile', async ({ address }) => {
  execFileSync(
    process.execPath,
    [
      '--test',
      '--test-concurrency=1',
      ...(badNetwork
        ? ['--test-timeout=600000', '--test-name-pattern=^612\\.8']
        : ['--test-timeout=120000', 'apps/mobile/tests/accounts.integration.ts']),
      'apps/mobile/tests/server.integration.ts'
    ],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        ...(badNetwork && { MOMO_BAD_NETWORK: '1' }),
        DATABASE_URL: `postgres://momo_api:local-api@${address}/momo`,
        TEST_WORKER_URL: `postgres://momo_worker:local-worker@${address}/momo`,
        // Only to open signup, which is a command on the server.
        TEST_OPERATOR_URL: `postgres://momo_migrate:local-migrate@${address}/momo`
      }
    }
  );
});
