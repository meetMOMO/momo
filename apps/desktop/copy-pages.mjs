import { copyFileSync, globSync } from 'node:fs';
import { basename, join } from 'node:path';

// The part of the build that tsc leaves out. Not `cp`, because the app is also built on Windows.
for (const file of globSync('src/*.{html,css}', { cwd: import.meta.dirname }))
  copyFileSync(join(import.meta.dirname, file), join(import.meta.dirname, 'dist', basename(file)));
