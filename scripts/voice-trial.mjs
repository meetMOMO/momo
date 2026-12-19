// Opt-in 305 trial, isolated fixture accounts and an already running local MLX receiver.
import { trial } from '../apps/api/tests/voice-trial.ts';
import { measure } from '../apps/web/tests/voice-trial.ts';
import { postgresLab } from './postgres-lab.mjs';

const model = process.argv[2] ?? '1.7b';
if (!['1.7b', '0.6b'].includes(model)) throw Error('Expected 1.7b or 0.6b');
await postgresLab('voice', ({ address }) => trial(address, model, measure));
