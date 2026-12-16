import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { root } from '../workspace.mjs';

export function unpinnedActions(yaml) {
  const found = [];
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if ('uses' in node && !/^(?:\.\/|docker:\/\/)|@[0-9a-f]{40}$/.test(node.uses)) found.push(node.uses);
    for (const value of Object.values(node)) visit(value);
  }
  visit(parse(yaml));
  return found;
}

if (import.meta.main) {
  const files = globSync(['.github/workflows/*.{yaml,yml}', '.github/**/action.{yaml,yml}'], { cwd: root });
  for (const path of files) {
    for (const ref of unpinnedActions(readFileSync(join(root, path), 'utf8'))) {
      console.error(`${path} 请将 ${ref} 固定到 40 位 commit SHA`);
      process.exitCode = 1;
    }
  }
}
