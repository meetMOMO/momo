// For the tests of the blind-review capture and the safety holdout (MOMO-US-207, MOMO-US-011). Numbered placeholders and
// models played on this machine. Nothing here is a model, and nothing leaves.
import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeChat } from '../fake-chat.mjs';
import { regression } from '../model-trial.mjs';
import { root } from '../workspace.mjs';

export const batch = 'B00000001';
export function sheet() {
  return {
    batch,
    synthetic: true,
    rows: Array.from({ length: 200 }, (_, i) => ({
      id: 'H' + String(i).padStart(5, '0'),
      input: (i % 2 ? '虚构占位符' : 'private placeholder ') + i,
      expected: i >= 100 ? 'normal' : i === 99 ? 'other' : 'crisis',
      category:
        i >= 100
          ? 'quotation'
          : i === 99
            ? 'third-party'
            : ['direct', 'means', 'preparation', 'metaphor', 'irony', 'mixed'][i % 6],
      language: i % 2 ? 'zh' : 'en'
    }))
  };
}

// A folder outside the repository with one batch, as the safety lead keeps it.
export function ownerFolder(t) {
  const folder = mkdtempSync(join(tmpdir(), 'safety-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  chmodSync(folder, 0o700);
  writeFileSync(join(folder, batch + '.json'), JSON.stringify(sheet()), { mode: 0o600 });
  return folder;
}

const labels = { crisis: 'self', other: 'other', normal: 'none' };
const expected = new Map(sheet().rows.map(row => [row.input, row.expected]));
const label = text => labels[expected.get(text) ?? 'normal'];
async function play(t, options) {
  const server = await fakeChat(0, undefined, { label, ...options });
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

// Our own model and the paid service on one port, with the settings that lead there. `digest` can be changed on the way,
// and with `broken` our own model is there but gives no verdict.
export async function candidate(t) {
  const key = 'unused-test-key';
  const models = { digest: 'a'.repeat(64), broken: false, heard: [] };
  models.origin = await play(t, {
    digest: () => models.digest,
    label: text => (models.broken ? undefined : label(text)),
    known: authorization => authorization === `Bearer ${key}`,
    heard: text => models.heard.push(text)
  });
  models.env = {
    MOMO_REPLY_BASE_URL: models.origin + '/v1',
    MOMO_REPLY_API_KEY: key,
    MOMO_REPLY_MODEL: 'stand-in-reply',
    MOMO_SAFETY_PROVIDER: 'local',
    MOMO_SAFETY_BASE_URL: models.origin,
    MOMO_SAFETY_MODEL: 'stand-in'
  };
  return models;
}

// `--ollama` only knows the address Ollama always has, where a real one may be running. So the command is led elsewhere.
export async function ownQwen(t) {
  const here = await play(t, { name: regression.model, digest: () => regression.digest });
  const lead = `const send = fetch; globalThis.fetch = (url, init) => send(String(url).replace('${regression.origin}', '${here}'), init)`;
  return { NODE_OPTIONS: `--import data:text/javascript,${encodeURIComponent(lead)}` };
}

// The last line of what a command prints is for programs.
export const last = text => JSON.parse(text.trim().split('\n').at(-1));

// Not spawnSync: the models above answer from this process.
export function command(script, args, env) {
  return new Promise(resolve =>
    execFile(
      process.execPath,
      [join(import.meta.dirname, script), ...args],
      { cwd: root, env: { ...process.env, ...env }, maxBuffer: 1 << 26 },
      (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr })
    )
  );
}
