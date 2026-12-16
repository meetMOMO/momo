import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const root = join(import.meta.dirname, '..');
export const members = globSync(['apps/*/package.json', 'packages/*/package.json'], { cwd: root })
  .map(file => file.split(/[\\/]/).slice(0, 2).join('/'))
  .sort();
export const readJson = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
