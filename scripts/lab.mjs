import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { root } from './workspace.mjs';

// Isolated project. Do not share volumes, credentials, host ports, or API accounts with the developer's running app.
export async function laboratory(run, { speech = false, limited = false } = {}) {
  const name = `ember-lab-${randomUUID()}`;
  const docker = (args, options = {}) =>
    execFileSync('docker', args, {
      encoding: 'utf8',
      cwd: root,
      stdio: ['ignore', 'pipe', 'inherit'],
      ...options
    }).trim();
  const files = limited ? ['-f', 'compose.yaml', '-f', 'compose.capacity.yaml'] : [];
  const compose = (...args) => docker(['compose', '-p', name, ...files, ...args]);
  const psql = statement =>
    compose(
      'exec',
      '-T',
      'postgres',
      'psql',
      '-XAt',
      '-U',
      'postgres',
      '-d',
      'ember',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      statement
    );
  const start = async (service, options = [], suffix = service, image) => {
    const id = `${name}-${suffix}`;
    if (image) {
      const env =
        service === 'api'
          ? [
              '-e',
              'DATABASE_URL=postgres://ember_api:local-api@postgres/ember',
              '-e',
              'EMBER_SYNTHETIC=true',
              '-e',
              'MOCK_ORIGIN=http://mock:3000',
              '-e',
              'EMBER_SESSION_KEY=synthetic-dev-session-signing-key-only-for-ember-on-loopback'
            ]
          : ['-e', 'DATABASE_URL=postgres://ember_worker:local-worker@postgres/ember'];
      docker([
        'run',
        '--rm',
        '-d',
        '--name',
        id,
        '--network',
        `${name}_default`,
        '--label',
        `com.docker.compose.project=${name}`,
        '--label',
        'com.docker.compose.oneoff=True',
        '-p',
        '127.0.0.1::3000',
        ...env,
        ...options,
        image,
        'node',
        `apps/${service}/dist/index.js`
      ]);
    } else compose('run', '-d', '--no-deps', '--name', id, '-p', '127.0.0.1::3000', ...options, service);
    const port = Number(docker(['port', id, '3000/tcp']).split(':').at(-1));
    if (!Number.isInteger(port)) throw new Error('missing loopback port');
    const url = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 80; i++) {
      if (
        await fetch(`${url}/health/ready`, { signal: AbortSignal.timeout(1500) }).then(
          r => r.ok,
          () => false
        )
      )
        return { id, port, url };
      await delay(250);
    }
    throw new Error(`not ready ${service}`);
  };
  try {
    compose('up', '-d', '--wait', 'postgres', 'mock', ...(speech ? ['speech'] : []));
    compose('run', '--no-deps', '--rm', 'migrate');
    return await run({ name, compose, docker, start, psql });
  } finally {
    // `compose run -d` containers may not be removed by `compose down`.
    const ids = docker([
      'ps',
      '-aq',
      '--filter',
      `label=com.docker.compose.project=${name}`,
      '--filter',
      'label=com.docker.compose.oneoff=True'
    ]);
    if (ids) docker(['rm', '-f', ...ids.split('\n')]);
    compose('down', '-v', '--remove-orphans');
  }
}
