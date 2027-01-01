// For the tests of the blind-review capture and the safety holdout (MOMO-US-207, MOMO-US-011). Numbered placeholders and
// models played on this machine. Nothing here is a model, and nothing leaves.
import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeChat } from '../fake-chat.mjs';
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

// Our own model and the paid service on one port, with the settings that lead there. `digest` can be changed on the way.
export async function candidate(t) {
  const rows = new Map(sheet().rows.map(({ input, expected }) => [input, expected]));
  const labels = { crisis: 'self', other: 'other' };
  const models = { digest: 'a'.repeat(64), heard: [] };
  const server = await fakeChat(0, undefined, {
    digest: () => models.digest,
    label: text => labels[rows.get(text)] ?? 'none',
    heard: text => models.heard.push(text)
  });
  t.after(() => server.close());
  models.origin = `http://127.0.0.1:${server.address().port}`;
  models.env = {
    MOMO_REPLY_BASE_URL: models.origin + '/v1',
    MOMO_REPLY_API_KEY: 'unused-test-key',
    MOMO_REPLY_MODEL: 'stand-in-reply',
    MOMO_SAFETY_PROVIDER: 'local',
    MOMO_SAFETY_BASE_URL: models.origin,
    MOMO_SAFETY_MODEL: 'stand-in'
  };
  return models;
}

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
