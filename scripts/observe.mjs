import { execFileSync } from 'node:child_process';
import { observationReport } from './observation-report.mjs';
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
else if (command === 'report') {
  // Read the durable log even when the sampler has finished. This must not recreate running services.
  const data = execFileSync(
    'docker',
    [...base, 'run', '--no-deps', '-T', '--rm', 'observer', 'cat', '/tmp/ember-samples.jsonl'],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
  );
  const logs = data
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line));
  console.log(JSON.stringify(observationReport(logs), null, 2));
} else throw Error('expected start, stop or report');
