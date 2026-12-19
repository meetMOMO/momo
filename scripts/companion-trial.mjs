// Synthetic users only. The fixed-clock run complements the seven natural days of human review.
import { execFileSync } from 'node:child_process';
import { postgresLab } from './postgres-lab.mjs';

await postgresLab('companion', async ({ address }) => {
  execFileSync(process.execPath, ['--test', '--test-concurrency=1', 'apps/api/tests/companion.integration.ts'], {
    stdio: 'inherit',
    env: {
      DATABASE_URL: 'postgres://momo_api:local-api@' + address + '/momo',
      TEST_WORKER_URL: 'postgres://momo_worker:local-worker@' + address + '/momo',
      MOMO_TRIAL_OLLAMA: process.argv.includes('--ollama') ? '1' : '0'
    }
  });
});
