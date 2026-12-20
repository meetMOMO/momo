import { execFile, spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { root } from '../workspace.mjs';
import { childEnv } from './child-env.mjs';
import { host } from './config.mjs';
import { available } from './ports.mjs';

const port = 4876;
const health = `http://${host}:${port}/health/ready`;
const guide = 'docs/local-voice.md';

// Read only the two effective settings from the running API, including Compose defaults and .env overrides.
export async function voiceSettings(signal, execute = promisify(execFile)) {
  const { stdout } = await execute(
    'docker',
    [
      'compose',
      '-p',
      'momo',
      '-f',
      'compose.yaml',
      'exec',
      '-T',
      'api',
      'node',
      '-e',
      'console.log(JSON.stringify([process.env.MOMO_LOCAL_INPUT, process.env.MOMO_LOCAL_SPEECH]))'
    ],
    { cwd: root, env: childEnv(), timeout: 4000, signal }
  );
  const [input, speech] = JSON.parse(stdout);
  return { input: input === 'mlx', speech: ['1.7b', '0.6b'].includes(speech) ? speech : null };
}

export async function checkVoice({ input, speech }, signal, url = health) {
  try {
    const res = await fetch(url, {
      headers: { 'X-Momo': 'local-voice' },
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(1000)])
    });
    if (res.ok) {
      const state = await res.json();
      return (
        state?.service === 'momo-local-voice' &&
        (!input || state.input === true) &&
        (!speech || state.speech === speech)
      );
    }
  } catch {
    // Connection refused, unrelated service, or an unresponsive receiver is not ready.
  }
  return false;
}

export async function startVoice(
  signal,
  {
    settings = voiceSettings,
    check = checkVoice,
    free = available,
    launch = spawn,
    supported = process.platform === 'darwin' && process.arch === 'arm64',
    python = process.env.MOMO_VOICE_PYTHON || join(homedir(), '.venvs/momo-voice/bin/python'),
    models = process.env.MOMO_VOICE_MODELS || join(homedir(), '.cache/momo-voice'),
    timeout = 45_000
  } = {}
) {
  const config = await settings(signal).catch(() => {
    signal.throwIfAborted();
    throw new Error('无法从开发 API 读取语音配置，请检查 docker compose ps。');
  });
  const { input, speech } = config;
  if (!input && !speech) return 'off';
  if (await check(config, signal)) return 'reuse';
  signal.throwIfAborted();
  if (!(await free(port))) throw new Error(`端口 ${port} 已占用，现有服务未就绪或模型配置不匹配。不会停止原进程。`);
  if (!supported) throw new Error(`自动启动需要 Apple Silicon，见 ${guide}。`);
  if (
    !(await access(python, constants.X_OK).then(
      () => true,
      () => false
    ))
  )
    throw new Error(`找不到可执行的语音 Python：${python}。请按 ${guide} 准备依赖和模型。`);
  signal.throwIfAborted();

  const shutdown = new AbortController();
  const child = launch(
    python,
    [
      '-B',
      'deploy/voice/server.py',
      '--models',
      models,
      ...(input ? ['--input'] : []),
      ...(speech ? ['--speech', speech] : [])
    ],
    {
      cwd: root,
      env: childEnv(),
      stdio: ['ignore', 'inherit', 'inherit'],
      signal: AbortSignal.any([signal, shutdown.signal])
    }
  );
  const exited = new AbortController();
  child.on('error', () => exited.abort());
  child.once('exit', () => exited.abort());
  const deadline = AbortSignal.timeout(timeout);
  const ready = AbortSignal.any([signal, deadline, exited.signal]);
  try {
    // The receiver only listens after loading the requested models. Probing never invokes inference.
    while (!(await check(config, ready))) await delay(200, undefined, { signal: ready });
    ready.throwIfAborted();
  } catch {
    shutdown.abort();
    signal.throwIfAborted();
    const reason = deadline.aborted ? '启动超时' : '启动失败';
    throw new Error(`本机语音${reason}。请检查上方输出，以及 ${guide} 中的依赖和模型配置。`);
  }
  child.once('exit', () => {
    if (!signal.aborted) console.warn('本机语音服务已退出，文本聊天仍可使用。');
  });
  return 'started';
}
