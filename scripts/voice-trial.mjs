// Opt-in 305 trial, isolated fixture accounts and an already running local MLX receiver.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { trial } from '../apps/api/tests/voice-trial.ts';
import { localModel } from '../apps/eval/tests/letta-loopback.ts';
import { measure } from '../apps/web/tests/voice-trial.ts';
import { postgresLab } from './postgres-lab.mjs';
import { writeVoiceReview } from './review/voice-pack.mjs';
import { verifyDelivery, voiceOptions, voiceSummary } from './review/voice-evidence.mjs';
import { root } from './workspace.mjs';

const { model, review, ollama } = voiceOptions(process.argv.slice(2));
const chat = ollama ? 'qwen3:8b' : 'voice-fixture';
const digest = '500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const build = review && `${git('rev-parse', 'HEAD')}+${git('status', '--porcelain') ? 'dirty' : 'clean'}`;

// Bind the compiled runtime, not just the source revision. Ignore unrelated in-progress documentation.
async function candidate() {
  if ((await localModel(chat)).digest !== digest) throw Error('Unexpected model');
  const hash = createHash('sha256');
  const paths = [
    'apps/api/dist/**/*.js',
    'packages/{admission,contract,core,database,llm,probe}/dist/**/*.js',
    'apps/web/src/**/*.{ts,tsx}',
    'apps/{api,web}/tests/voice-trial.ts',
    'deploy/voice/server.py',
    'scripts/voice-trial.mjs',
    'scripts/review/voice-*.mjs',
    'packages/database/drizzle/*.sql',
    'pnpm-lock.yaml'
  ];
  for (const file of globSync(paths, { cwd: root }).sort())
    hash
      .update(file)
      .update('\0')
      .update(readFileSync(join(root, file)))
      .update('\0');
  return hash.digest('hex');
}

const samples = [];
let stage = 'model';
try {
  const runtime = ollama && (await candidate());
  stage = 'playback';
  const run = (url, rows, name) =>
    measure(url, rows, name, sample => {
      samples.push(sample);
      console.log(JSON.stringify(sample));
    });
  const capture = await postgresLab('voice', ({ address }) => trial(address, model, run, review, ollama), {
    quiet: true
  });
  stage = 'verification';
  if (capture.chat !== chat || (ollama && (await candidate()) !== runtime)) throw Error('Candidate changed');
  const evidence = ollama
    ? { digest, runtime, ...verifyDelivery(capture, samples), historyEvidence: capture.evidence.historyEvidence }
    : {};
  const { version: browser, playback } = capture.browser;
  const summary = {
    browser,
    chat,
    voiceOrigin: capture.voiceOrigin,
    playback,
    ...voiceSummary(samples),
    ...evidence,
    ...(ollama ? { promptEvidence: capture.promptEvidence } : {})
  };
  console.log(JSON.stringify(summary));
  stage = 'export';
  if (review) console.log('Synthetic review:', await writeVoiceReview({ ...capture, samples, summary }, build));
  if (!summary.automatedPassed) process.exitCode = 1;
} catch {
  // Playwright and database errors may carry the full request. Report only the failed stage and anonymous index.
  const failed = stage === 'playback' && samples.length < 30 ? String(samples.length + 1).padStart(2, '0') : undefined;
  console.error(JSON.stringify({ chat, stage, failed, ...voiceSummary(samples), automatedPassed: false }));
  process.exitCode = 1;
}
