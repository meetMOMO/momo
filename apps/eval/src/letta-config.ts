import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

export function parseRunCount(raw?: string) {
  if (raw === undefined || raw.trim() === '') return 1;
  if (!/^[1-5]$/.test(raw.trim())) throw new Error('Invalid LETTA_EVAL_RUNS');
  return Number(raw);
}

// Never spread the caller's environment or evaluate arbitrary .env settings in the SDK process.
export function parseTrialConfig(env: NodeJS.ProcessEnv, file: NodeJS.ProcessEnv = {}) {
  const key = (env.OPENAI_API_KEY ?? file.OPENAI_API_KEY)?.trim();
  const model = (env.OPENAI_MODEL ?? file.OPENAI_MODEL ?? 'gpt-5.4-mini').trim();
  const endpoint = (env.OPENAI_BASE_URL ?? file.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').trim();
  if (!key || /\s/.test(key)) throw new Error('Invalid OPENAI_API_KEY');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model)) throw new Error('Invalid OPENAI_MODEL');
  const url = URL.parse(endpoint);
  const loopback = url && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (
    !url ||
    !(url.protocol === 'https:' || (loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    /[?#\s\\]/.test(endpoint)
  )
    throw new Error('Invalid OPENAI_BASE_URL');
  const runs = parseRunCount(env.LETTA_EVAL_RUNS ?? file.LETTA_EVAL_RUNS);
  return { key, model, baseURL: url.href.replace(/\/+$/, ''), runs };
}

export async function loadTrialConfig() {
  const env = process.env;
  if (
    env.OPENAI_API_KEY !== undefined &&
    env.OPENAI_MODEL !== undefined &&
    env.OPENAI_BASE_URL !== undefined &&
    env.LETTA_EVAL_RUNS !== undefined
  ) {
    return parseTrialConfig(env);
  }
  const file = await readFile(new URL('../../../.env', import.meta.url), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  return parseTrialConfig(env, parseEnv(file));
}

// Letta Code 0.34.101 reads the OpenAI endpoint from its local provider record,
// not OPENAI_BASE_URL. The 'not-needed' sentinel lets it use the key from env.
export async function prepareProvider(env: NodeJS.ProcessEnv, config: ReturnType<typeof parseTrialConfig>) {
  const dir = join(env.LETTA_LOCAL_BACKEND_DIR!, 'providers');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const timestamp = new Date().toISOString();
  const openai = {
    id: 'local-provider-openai',
    name: 'openai',
    provider_type: 'openai',
    provider_category: 'byok',
    auth: { type: 'api', key: 'not-needed' },
    base_url: config.baseURL,
    created_at: timestamp,
    updated_at: timestamp
  };
  await writeFile(join(dir, 'auth.json'), JSON.stringify({ version: 1, providers: { openai } }), {
    mode: 0o600,
    flag: 'wx'
  });
  return { ...env, OPENAI_API_KEY: config.key, OPENAI_MODEL: config.model };
}
