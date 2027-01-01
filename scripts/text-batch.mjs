// The text batch (H1–H6, the seven-day trial 210) keeps greetings, voice and the optional understanding models off.
// A developer's .env often turns some of them on, so the batch is started with every switch written out and the running
// containers are checked, not the files. Usage: pnpm dev:up:text, then pnpm dev:text:check.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { root } from './workspace.mjs';

export const switches = {
  api: {
    MOMO_GREETING: 'off',
    MOMO_SPEECH: 'off',
    MOMO_LOCAL_INPUT: 'off',
    MOMO_LOCAL_SPEECH: 'off',
    MOMO_SPEAK_FIRST: '',
    MOMO_INTENT_MODEL: '',
    MOMO_RECALL_MODEL: '',
    MOMO_UNDERSTAND_TRIAL: '',
    // The batch is about the model on this machine, for the replies and for the checks (MOMO-US-408).
    MOMO_REPLY_BASE_URL: '',
    MOMO_REPLY_API_KEY: '',
    MOMO_REPLY_MODEL: '',
    MOMO_SAFETY_PROVIDER: '',
    MOMO_SAFETY_BASE_URL: '',
    MOMO_SAFETY_API_KEY: '',
    MOMO_SAFETY_MODEL: '',
    // One missing setting of each service keeps reading aloud off (MOMO-US-406, 411).
    MINIMAX_API_KEY: '',
    BAILIAN_TTS_API_KEY: ''
  },
  worker: { MOMO_EXTRACT_MODEL: '', MOMO_UNDERSTAND_TRIAL: '' }
};

// Names of the switches that differ. An unset optional model and an empty one mean the same: rules only.
export function mismatches(service, text) {
  const actual = new Map(
    text
      .split('\n')
      .filter(line => line.includes('='))
      .map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()])
  );
  return Object.entries(switches[service])
    .filter(([name, expected]) => {
      const value = actual.get(name) ?? '';
      return expected === '' ? value !== '' && value !== 'false' : value !== expected;
    })
    .map(([name]) => name);
}

const compose = (args, options = {}) =>
  execFileSync('docker', ['compose', '-f', 'compose.yaml', '-f', 'compose.local.yaml', ...args], {
    cwd: root,
    encoding: 'utf8',
    ...options
  });

function up() {
  const build =
    process.env.MOMO_BUILD ||
    execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  // Empty values still override .env, which Compose reads with a lower priority than the environment.
  const env = { ...process.env, ...switches.api, ...switches.worker, MOMO_BUILD: build };
  // Every service runs the same image tag, so build it once. See x-runtime in compose.yaml.
  compose(['build', 'api'], { stdio: 'inherit', env });
  compose(['up', '-d', '--wait'], { stdio: 'inherit', env });
}

function check() {
  const wrong = Object.keys(switches).flatMap(service =>
    mismatches(service, compose(['exec', '-T', service, 'printenv'])).map(name => `${service}.${name}`)
  );
  const build = compose(['exec', '-T', 'api', 'sh', '-c', 'printf %s "$MOMO_BUILD"']);
  console.log(JSON.stringify({ textBatch: !wrong.length, build: build || 'dev', wrong }));
  if (wrong.length) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.argv[2];
  if (command === 'up') up();
  else if (command !== 'check') throw new Error('usage: text-batch.mjs up|check');
  check();
}
