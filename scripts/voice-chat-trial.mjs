// Opt-in 304.2. No cloud fallback, model downloads or physical microphone.
import assert from 'node:assert/strict';
import { voiceChatTrial } from '../apps/api/tests/voice-chat-trial.ts';
import { localModel } from '../apps/eval/tests/letta-loopback.ts';
import { replayVoiceChat } from '../apps/web/tests/voice-chat-trial.ts';
import { postgresLab } from './postgres-lab.mjs';

assert.deepEqual(process.argv.slice(2), ['--ollama'], 'node scripts/voice-chat-trial.mjs --ollama');
const model = 'qwen3:8b';
const { digest } = await localModel(model);
const summary = await postgresLab('voice-chat', ({ address }) => voiceChatTrial(address, replayVoiceChat));
assert.equal((await localModel(model)).digest, digest, 'Chat model changed during the trial');
console.log(JSON.stringify({ ...summary, digest }));
