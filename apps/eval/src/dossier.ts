import { readFileSync } from 'node:fs';
import { assess, blankDossier, registry, signedData, type Scope, type Dossier } from './admission.js';
import { rehearseText } from './rehearsal.js';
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
  if ((command !== 'verify' && command !== 'rehearse') || !submission || !keys) throw Error('missing inputs');
  const d: Dossier = JSON.parse(readFileSync(submission, 'utf8'));
  const check = command === 'rehearse' ? rehearseText : assess;
  const verdict = check(data as Scope, d, registry(keys));
  console.log(JSON.stringify(verdict, null, 2));
  if (!verdict.eligible) process.exitCode = 1;
}
if (import.meta.main) {
  try {
    run();
  } catch {
    console.error(
      '材料格式或公钥无效。用法为 init <范围>、payload <材料> 或 verify|rehearse <当前范围> <材料> <可信公钥目录>。'
    );
    process.exitCode = 2;
  }
}
