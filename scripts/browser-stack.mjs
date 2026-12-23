import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from './workspace.mjs';

// Runs the whole Playwright suite against a disposable stack whose model is apps/web/browser/fake-model.mjs, so the
// specs that call requireStack() run too. Extra arguments (spec names, --grep) go to Playwright. An existing
// COMPOSE_FILE keeps its image tag. MOMO_WEB_PORT and MOMO_API_PORT pin the ports, otherwise free ones are used.
// With MOMO_TEST_OLLAMA=1 the stack talks to the installed Ollama instead, for local.spec.ts. MOMO_INTENT_MODEL and the
// other model settings of compose.local.yaml apply to this stack only, so a trial never touches the developer stack.
export async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

export function composeFiles(env = process.env) {
  const files = env.COMPOSE_FILE ? env.COMPOSE_FILE.split(delimiter) : ['compose.yaml'];
  // The local chat (/api/local) only exists with the developer overlay.
  return files.some(file => basename(file) === 'compose.local.yaml') ? files : [...files, 'compose.local.yaml'];
}

// host.docker.internal is built in on Docker Desktop. The explicit mapping makes it work on Linux (CI) as well.
export const overlay = (fake, api) => `services:
  api:
    environment:
      MOMO_LOCAL_PROJECT: momo
      MOMO_LOCAL_INPUT: 'off'
      MOMO_LOCAL_SPEECH: 'off'
      MOMO_OLLAMA_ORIGIN: http://host.docker.internal:${fake}
    extra_hosts: ['host.docker.internal:host-gateway']
    ports: !override ['127.0.0.1:${api}:3000']
  worker:
    ports: !override []
`;

async function main(args) {
  const name = `momo-browser-${randomUUID()}`;
  const installed = process.env.MOMO_TEST_OLLAMA === '1';
  const [web, api, fake] = await Promise.all([
    process.env.MOMO_WEB_PORT ?? freePort(),
    process.env.MOMO_API_PORT ?? freePort(),
    installed ? 11434 : freePort()
  ]);
  const directory = mkdtempSync(join(tmpdir(), 'momo-browser-'));
  const file = join(directory, 'compose.yaml');
  writeFileSync(file, overlay(fake, api));
  const compose = (...rest) =>
    execFileSync('docker', ['compose', '-p', name, ...[...composeFiles(), file].flatMap(f => ['-f', f]), ...rest], {
      cwd: root,
      stdio: 'inherit'
    });
  const model = installed
    ? undefined
    : spawn(process.execPath, ['apps/web/browser/fake-model.mjs', String(fake)], { cwd: root, stdio: 'ignore' });
  // Ctrl-C and a terminate signal end the child tests too. The finally block below then tears the stack down. The
  // handlers stay registered, so a second signal cannot skip the teardown, and a signal that arrives while compose is
  // still starting stops the run before any test starts.
  let playwright;
  let stopping = false;
  const interrupt = signal => () => {
    stopping = true;
    process.exitCode = 128 + signal;
    playwright?.kill('SIGTERM');
  };
  process.on('SIGINT', interrupt(2));
  process.on('SIGTERM', interrupt(15));
  try {
    // Every service runs the same image tag, so build it once. See x-runtime in compose.yaml.
    compose('build', 'api');
    if (stopping) return;
    compose('up', '-d', '--wait', 'api', 'worker');
    if (stopping) return;
    playwright = spawn(
      'pnpm',
      ['--dir', 'apps/web', 'exec', 'playwright', 'test', '-c', 'playwright.chat.config.ts', '--workers=1', ...args],
      {
        cwd: root,
        stdio: 'inherit',
        // The specs that script the stand-in model's answers stay skipped when a real one is used.
        env: {
          ...process.env,
          ...(installed ? {} : { MOMO_TEST_STACK: '1' }),
          MOMO_WEB_PORT: String(web),
          MOMO_API_PORT: String(api)
        }
      }
    );
    const code = await new Promise(resolve =>
      playwright.on('close', (code, signal) => resolve(code ?? (signal ? 1 : 0)))
    );
    process.exitCode ||= code;
  } finally {
    model?.kill();
    try {
      compose('down', '-v', '--remove-orphans');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
