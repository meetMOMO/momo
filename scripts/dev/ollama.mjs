import { spawn } from 'node:child_process';
import { childEnv } from './child-env.mjs';
import { available } from './ports.mjs';
import { host } from './config.mjs';

// The model is optional for synthetic tests. Never pull a model, take over an occupied port
// or terminate an Ollama service that the developer started independently.
export async function startOllama(signal, free = available, launch = spawn, env = process.env) {
  if (!(await free(11434))) return 'reuse';
  signal.throwIfAborted();
  const child = launch('ollama', ['serve'], {
    env: { ...childEnv(env), OLLAMA_HOST: `${host}:11434`, OLLAMA_NO_CLOUD: '1', OLLAMA_NOPRUNE: '1' },
    stdio: 'ignore',
    signal
  });
  return new Promise(resolve => {
    child.once('spawn', () => resolve('started'));
    child.on('error', () => resolve('unavailable'));
    child.once('exit', () => {
      if (!signal.aborted) console.warn('Ollama 已退出，请检查本机模型服务。');
    });
  });
}
