// Opt-in canary audit for 303 AC8 and 304 AC11, local chat model only. No cloud fallback, model downloads or
// physical microphone. Prints counts and identifiers, never transcripts, replies or user text.
import assert from 'node:assert/strict';
import { writeSync } from 'node:fs';
import { voicePrivacyAudit } from '../apps/api/tests/voice-privacy-audit.ts';
import { localModel } from '../apps/eval/tests/letta-loopback.ts';
import { runPrivacyAudit } from '../apps/web/tests/voice-privacy-audit.ts';
import { postgresLab } from './postgres-lab.mjs';

assert.deepEqual(process.argv.slice(2), ['--ollama'], 'node scripts/voice-privacy-audit.mjs --ollama');
const model = 'qwen3:8b';
const { digest } = await localModel(model);
// Progress goes straight to fd 2 so the audit's own capture of process output stays clean.
const progress = message => writeSync(2, new Date().toISOString() + ' ' + message + '\n');
const summary = await postgresLab('voice-audit', ({ address, compose }) =>
  voicePrivacyAudit(address, compose, (api, hooks, crisis, note) => runPrivacyAudit(api, hooks, crisis, note), progress)
);
assert.equal((await localModel(model)).digest, digest, 'Chat model changed during the audit');
console.log(JSON.stringify({ ...summary, digest }, null, 1));
process.exitCode = summary.failures.length ? 1 : 0;
