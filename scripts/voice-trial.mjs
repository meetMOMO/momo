// Opt-in 305 trial, isolated fixture accounts and an already running local MLX receiver.
import { trial } from '../apps/api/tests/voice-trial.ts';
import { measure } from '../apps/web/tests/voice-trial.ts';
import { postgresLab } from './postgres-lab.mjs';
import { writeVoiceReview } from './review/voice-pack.mjs';
import { execFileSync } from 'node:child_process';
import { root } from './workspace.mjs';

const model = process.argv[2] ?? '1.7b';
if (!['1.7b', '0.6b'].includes(model)) throw Error('Expected 1.7b or 0.6b');
const review = process.argv[3] === '--review';
if (process.argv.length > (review ? 4 : 3)) throw Error('Expected optional --review');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const build = review && `${git('rev-parse', 'HEAD')}+${git('status', '--porcelain') ? 'dirty' : 'clean'}`;
await postgresLab('voice', async ({ address }) => {
  const result = await trial(address, model, measure, review);
  if (review) console.log('Synthetic review:', await writeVoiceReview(result, build));
});
