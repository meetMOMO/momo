import { execFileSync } from 'node:child_process';
import { root } from './workspace.mjs';
const docker = (...args) => execFileSync('docker', args, { cwd: root, stdio: 'inherit' });
const base = ['compose', '-p', 'ember-observation', '-f', 'compose.yaml', '-f', 'compose.observation.yaml'];
const command = process.argv[2];
if (command === 'start') {
  docker('compose', 'build', 'api');
  process.env.OBSERVATION_BUILD = execFileSync(
    'docker',
    ['image', 'inspect', '--format', '{{.Id}}', 'aiao-ember:dev'],
    { encoding: 'utf8' }
  ).trim();
  docker(...base, 'up', '-d', '--no-build', '--wait', 'observer');
} else if (command === 'stop') docker(...base, 'down');
else if (command === 'report')
  docker(...base, 'run', '--no-deps', '-T', '--rm', 'observer', 'node', 'apps/api/tests/observe.mjs', 'report');
else throw Error('expected start, stop or report');
