import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { mmomos, root } from './workspace.mjs';

const outputs = ['dist', 'coverage', ...mmomos.map(path => `${path}/dist`)];
await Promise.all(outputs.map(path => rm(join(root, path), { recursive: true, force: true })));
