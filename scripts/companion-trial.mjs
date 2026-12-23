// Synthetic users only. The fixed-clock run complements the seven natural days of human review.
import { execFileSync } from 'node:child_process';
import { postgresLab } from './postgres-lab.mjs';

await postgresLab('companion', async ({ address }) => {
  // Optional: --only=<regex> runs just the matching tests.
  const only = process.argv.find(arg => arg.startsWith('--only='))?.slice(7);
  const filter = only ? ['--test-name-pattern=' + only] : [];
  execFileSync(
    process.execPath,
    ['--test', '--test-concurrency=1', ...filter, 'apps/api/tests/companion.integration.ts'],
    {
      stdio: 'inherit',
      env: {
        DATABASE_URL: 'postgres://momo_api:local-api@' + address + '/momo',
        TEST_WORKER_URL: 'postgres://momo_worker:local-worker@' + address + '/momo',
        MOMO_TRIAL_OLLAMA: process.argv.includes('--ollama') ? '1' : '0'
      }
    }
  );
});
