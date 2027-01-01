import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { root } from './workspace.mjs';

// The files of deploy/server that go beside the images on the server (MOMO-US-402). A new setting reaches a program only
// through compose.yaml, so a new image with old files starts and ignores it. What was committed counts, which is also
// what `git archive` sends.
const git = (...args) => execFileSync('git', args, { cwd: root });
// Nothing reads these on the server. They went into the images, or are there to be copied or renamed once. A new file counts
// until somebody writes it down here.
const unread = /(?:^\.gitignore|\.example(?:\.json)?|Dockerfile(?:\.dockerignore)?|^Caddyfile|\.caddy|^web\.sh)$/;

// A line for each file, as `sha256sum` writes it. The image carries them as a label, and `momo.sh deploy` compares.
export const fileDigests = (commit = 'HEAD') =>
  git('ls-tree', '-r', '--name-only', `${commit}:deploy/server`)
    .toString()
    .trim()
    .split('\n')
    .filter(name => !unread.test(name))
    .map(name => {
      const content = git('cat-file', 'blob', `${commit}:deploy/server/${name}`);
      return `${createHash('sha256').update(content).digest('hex')}  ${name}`;
    })
    .join('\n');

// Safe to repeat: what the server wrote itself is not in the archive, so it stays.
export const sendFiles = (commit = 'HEAD') =>
  `git archive ${commit}:deploy/server | ssh <服务器> 'mkdir -p momo && tar -xf - -C momo'`;
