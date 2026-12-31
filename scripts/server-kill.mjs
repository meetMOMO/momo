import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Kills momo.sh at a step of our choice, really and with everything it started (MOMO-US-413 AC5). A step is a program it
// runs. Something is put in front of those in `bin`, which has to come first in PATH. Each call takes the next number.
export const changing = ['docker', 'ssh', 'mv', 'rm', 'rmdir', 'mkdir', 'sync'];
export function trap(place, names, path) {
  const [steps, bin] = [join(place, 'steps'), join(place, 'bin')];
  const own = `case "$n $1" in "$(/bin/cat '${place}/stop' 2>/dev/null)") kill -s KILL -- "-$(/bin/cat '${place}/pid')" ;; esac`;
  for (const name of names) {
    let real = path
      .split(':')
      .map(folder => join(folder, name))
      .find(existsSync);
    if (real === join(bin, name)) renameSync(real, (real = join(place, `${name}.behind`)));
    // Waiting for the disk of a busy machine is not what this is about.
    if (name === 'sync') real = '/usr/bin/true';
    writeFileSync(
      join(bin, name),
      `#!/bin/sh
printf '%s\\n' "$*" >>'${place}/arguments'
stop() { ${own}; }
n=$(/bin/ls '${steps}' | /usr/bin/wc -l)
while n=$((n + 1)); ! /bin/mkdir "${steps}/$n" 2>/dev/null; do :; done
stop before
'${real}' "$@"
code=$?
stop after
exit $code
`
    );
    chmodSync(join(bin, name), 0o755);
  }
}
// `step` 0 is never reached. What the programs were given is left in the file `arguments`.
export function runUntil(place, env, step, when, ...args) {
  rmSync(join(place, 'steps'), { recursive: true, force: true });
  mkdirSync(join(place, 'steps'));
  writeFileSync(join(place, 'stop'), `${step} ${when}`);
  const start = ['-c', 'echo $$ >pid; exec ./momo.sh "$@"', 'sh', ...args];
  const child = spawn('/bin/sh', start, { cwd: place, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => (output += text));
  return new Promise(resolve =>
    child.once('close', (status, signal) =>
      resolve({
        killed: signal === 'SIGKILL',
        status,
        output,
        given: () => readFileSync(join(place, 'arguments'), 'utf8')
      })
    )
  );
}
