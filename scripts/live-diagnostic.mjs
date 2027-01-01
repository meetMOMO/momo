// Live-model diagnostics on synthetic accounts only (MOMO-US-007 AC4, MOMO-US-009, MOMO-US-013 AC1/AC4 and
// MOMO-US-114 AC1-4). Needs Ollama with qwen3:8b.
// Usage: node scripts/live-diagnostic.mjs language|intent|chat|honesty [--group=<name>]. Prints counts and item ids, never
// text. MOMO_TRIAL_TRANSCRIPT=<file outside the repository> also saves the replies of honesty for a person to read.
// recheck, replay, load and blind (MOMO-US-409, MOMO-US-213) and manner (MOMO-US-018) can also use the reply model of
// MOMO-US-408, see review/recheck.mjs:
//   recheck|replay|manner|load [--models=env [--price=<in>,<out>] --pay=<requests>] [--people=1,5,10] [--rounds=10]
//   blind <batch.json> <other batch.json>
import { execFileSync } from 'node:child_process';
import { postgresLab } from './postgres-lab.mjs';

const files = {
  language: 'language-live.local.ts',
  intent: 'intent-live.local.ts',
  chat: 'intent-chat-live.local.ts',
  honesty: 'honesty-live.local.ts'
};
const [mode, ...args] = process.argv.slice(2);
if (['recheck', 'replay', 'manner', 'load', 'blind'].includes(mode)) {
  const { run } = await import('./review/recheck.mjs');
  await run(mode, args);
  process.exit();
}
const file = files[mode];
if (!file)
  throw new Error(
    'usage: live-diagnostic.mjs language|intent|chat|honesty|recheck|replay|manner|load|blind [--group=<name>]'
  );
if (args.some(arg => arg.startsWith('--models=')))
  throw new Error('这几组只测本机 Ollama。外部模型用 recheck、replay、manner 或 load');
const group = process.argv.find(arg => arg.startsWith('--group='))?.slice(8);

await postgresLab('diagnostic', async ({ address }) => {
  execFileSync(
    process.execPath,
    ['--test', '--test-concurrency=1', '--test-timeout=3600000', 'apps/api/tests/' + file],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: 'postgres://momo_api:local-api@' + address + '/momo',
        TEST_WORKER_URL: 'postgres://momo_worker:local-worker@' + address + '/momo',
        MOMO_TRIAL_OLLAMA: '1',
        ...(group ? { MOMO_LANG_ONLY: group } : {})
      }
    }
  );
});
