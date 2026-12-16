import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { observationBuild, observationProject, observationReport } from './observation-report.mjs';
import { observedServices, serviceHistory } from './service-history.mjs';
import { root } from './workspace.mjs';
const docker = (...args) => execFileSync('docker', args, { cwd: root, stdio: 'inherit' });
const [command, batch, extra] = process.argv.slice(2);
if (!['start', 'stop', 'watch', 'report'].includes(command) || extra !== undefined)
  throw Error('node scripts/observe.mjs <start|stop|watch|report> [批次名]');
const project = observationProject(batch);
const base = ['compose', '-p', project, '-f', 'compose.yaml', '-f', 'compose.observation.yaml'];
const read = args => execFileSync('docker', args, { cwd: root, encoding: 'utf8', timeout: 12000 }).trim();
const volumes = read(['volume', 'ls', '--filter', `label=com.docker.compose.project=${project}`, '--quiet']).split(
  '\n'
);
const samplesVolume = `${project}_samples`;
const hasSamples = volumes.includes(samplesVolume);
function readReport() {
  if (!hasSamples) throw Error(`未找到 ${project} 的观测卷`);
  // No Compose run: a typo in the batch must never create a new volume or attach to the project network.
  const data = read([
    'run',
    '--rm',
    '--network',
    'none',
    '--read-only',
    '--pull',
    'never',
    '--mount',
    `type=volume,source=${samplesVolume},target=/samples,readonly`,
    '--entrypoint',
    'cat',
    'postgres:18-alpine',
    '/samples/ember-samples.jsonl'
  ]);
  return observationReport(data.split('\n').filter(Boolean).map(JSON.parse));
}
// A point-in-time snapshot only. Do not read environment variables or modify the sampler's volume.
function services() {
  const ids = read([...base, 'ps', '-aq', ...observedServices]);
  if (!ids) return [];
  const format =
    '{{index .Config.Labels "com.docker.compose.service"}} {{.State.StartedAt}} {{.State.Status}} {{.RestartCount}} {{.Image}} {{.Id}} {{with index .State "Health"}}{{.Status}}{{else}}none{{end}}';
  return read(['inspect', '--format', format, ...ids.split('\n')])
    .split('\n')
    .map(line => {
      const [service, startedAt, status, restarts, image, id, health] = line.split(' ');
      return { service, startedAt, status, automaticRestarts: Number(restarts), image, id, health };
    });
}
if (command === 'start') {
  if (read([...base, 'ps', '-q', 'observer'])) throw Error(`${project} 正在运行，使用 report 查看进度`);
  if (hasSamples !== volumes.includes(`${project}_postgres`))
    throw Error('观测卷与数据库卷不配对，保留原始记录并另建批次');
  const expected = observationBuild(process.env.OBSERVATION_BUILD, hasSamples ? readReport() : undefined);
  if (!expected) docker('compose', 'build', 'api');
  const build = read(['image', 'inspect', '--format', '{{.Id}}', expected ?? 'aiao-ember:dev']);
  if (expected && expected !== build) throw Error('未找到本批次的原始镜像');
  for (const row of services())
    if (row.service !== 'postgres' && row.image !== build) throw Error(`${row.service} 已有容器与指定构建不符`);
  process.env.OBSERVATION_BUILD = build;
  docker(...base, 'up', '-d', '--no-build', '--no-recreate', '--wait', 'observer');
  const current = services();
  for (const name of observedServices.filter(service => service !== 'postgres')) {
    if (current.find(row => row.service === name)?.image !== build) throw Error(`${name} 实际镜像与记录不一致`);
  }
  console.log(JSON.stringify({ project, build }));
} else if (command === 'stop') docker(...base, 'down');
else {
  const report = readReport();
  const start = Date.parse(report.start);
  const directory = join(root, '.review-kits', 'observation', batch ?? '');
  const file = join(directory, `${start}.jsonl`);
  if (command === 'watch') {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const end = Date.parse(report.end);
    console.log(JSON.stringify({ project, file, end: report.end }));
    while (Date.now() < end) {
      let snapshot = null;
      try {
        snapshot = services();
      } catch {
        // The Docker daemon itself may be offline. Preserve the failure without diagnostics or secrets.
      }
      const time = Date.now();
      if (time >= end) break;
      appendFileSync(file, JSON.stringify({ time, services: snapshot }) + '\n', { mode: 0o600, flush: true });
      await delay(Math.min(60000, end - time));
    }
  } else {
    const samples = existsSync(file)
      ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
      : [];
    const history = serviceHistory(samples, start, Date.now(), report.build);
    console.log(JSON.stringify({ project, ...report, serviceSnapshot: services(), serviceHistory: history }, null, 2));
  }
}
