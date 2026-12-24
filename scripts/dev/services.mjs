import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { root } from '../workspace.mjs';
import { childEnv } from './child-env.mjs';
import { address, backends, internal, sites } from './config.mjs';

export async function containers(execute = promisify(execFile)) {
  const { stdout } = await execute(
    'docker',
    ['compose', '-p', 'momo', '-f', 'compose.yaml', 'ps', '--all', '--format', 'json'],
    { cwd: root, timeout: 4000, env: childEnv() }
  );
  return stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .flatMap(line => JSON.parse(line));
}

// A generic HTTP 200 (including SPA fallback) is not enough to reuse an occupied port.
export async function checkHttp(service) {
  const start = performance.now();
  const { id, path } = service;
  try {
    const res = await fetch(address(service) + path, {
      signal: AbortSignal.timeout(2000),
      redirect: 'error'
    });
    let ready = false;
    if (id === 'web' || id === 'pages') {
      const page = await res.text();
      ready =
        res.ok &&
        page.includes('name="application-name" content="Momo"') &&
        (id === 'web' ? page.includes('/@vite/client') : page.includes('/assets/') && !page.includes('/@vite/client'));
    } else {
      ready = res.ok && (await res.json()).ready === true;
    }
    return { id, ready, ms: Math.round(performance.now() - start) };
  } catch {
    return { id, ready: false };
  }
}

// Probe from the API container's perspective. Never send chat data or invoke inference on a timer.
export async function checkModel(api = backends[0]) {
  try {
    const res = await fetch(`${address(api)}/api/local/model`, {
      redirect: 'error',
      signal: AbortSignal.timeout(3600)
    });
    if (res.ok) {
      // Older APIs only supported Ollama and omitted the provider.
      const { provider = 'ollama', model, state } = await res.json();
      if (provider === 'openai' && state === 'unconfigured') {
        // Never forward a rejected model, provider options or configuration diagnostics.
        return { provider, model: null, state };
      }
      if (
        ['openai', 'ollama', 'external'].includes(provider) &&
        typeof model === 'string' &&
        model.trim() &&
        ['ready', 'missing', 'offline'].includes(state)
      ) {
        return { provider, model, state };
      }
    }
  } catch {
    /* API may still be booting. */
  }
  return { state: 'unavailable' };
}
export async function status() {
  const [checks, rows, model] = await Promise.all([
    Promise.all([...sites, ...backends].map(checkHttp)),
    containers().catch(() => []),
    checkModel()
  ]);
  for (const { id } of internal) {
    checks.push({
      id,
      ready: rows.some(row => row.Service === id && row.State === 'running' && row.Health === 'healthy')
    });
  }
  const migrated = rows.some(row => row.Service === 'migrate' && row.State === 'exited' && row.ExitCode === 0);
  return { checks, migrated, model };
}
