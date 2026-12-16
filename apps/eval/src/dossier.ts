import { createPublicKey, type KeyObject } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assess, blankDossier, roles, signedData, type Scope, type Dossier } from './admission.js';

// Trust material comes from an independently distributed directory, never from the submitted document.
function registry(directory: string) {
  const keys: Partial<Record<(typeof roles)[number], KeyObject>> = {};
  for (const role of roles) {
    const path = join(directory, `${role}.pem`);
    if (!existsSync(path)) continue;
    const pem = readFileSync(path, 'utf8').trim();
    if (!/^-----BEGIN PUBLIC KEY-----\s+[A-Za-z0-9+/=\s]+-----END PUBLIC KEY-----$/.test(pem))
      throw Error('invalid public key');
    keys[role] = createPublicKey(pem);
  }
  return keys;
}
function run() {
  const [command, file, submission, keys] = process.argv.slice(2);
  if (!file) throw Error('missing input');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (command === 'init') {
    process.stdout.write(JSON.stringify(blankDossier(data as Scope), null, 2) + '\n');
    return;
  }
  if (command === 'payload') {
    process.stdout.write(signedData(data as Dossier));
    return;
  }
  if (command !== 'verify' || !submission || !keys) throw Error('missing inputs');
  const d: Dossier = JSON.parse(readFileSync(submission, 'utf8'));
  const verdict = assess(data as Scope, d, registry(keys));
  console.log(JSON.stringify(verdict, null, 2));
  if (!verdict.eligible) process.exitCode = 1;
}
if (import.meta.main) {
  try {
    run();
  } catch {
    console.error(
      '材料格式或公钥无效。用法为 init <范围>、payload <材料> 或 verify <当前范围> <材料> <可信公钥目录>。'
    );
    process.exitCode = 2;
  }
}
