import { startOllama } from './ollama.mjs';
import { hold } from './task.mjs';
import { startVoice } from './voice.mjs';

await hold(async ({ signal }) => {
  const model = await startOllama(signal).catch(() => 'unavailable');
  if (model === 'started') console.info('启动本机 Ollama');
  else if (model === 'reuse') console.info('保留本机 11434 端口的已有服务');
  else if (model === 'unavailable') console.info('未能启动 Ollama，仍可使用已配置的 OpenAI 或模拟联调。');
  const voice = await startVoice(signal).catch(error => {
    signal.throwIfAborted();
    console.warn(`${error.message} 文本聊天仍可使用。`);
  });
  if (voice === 'started') console.info('本机语音服务已就绪');
  else if (voice === 'reuse') console.info('复用已就绪的本机语音服务');
  else if (voice === 'off') console.info('未开启本机语音服务');
});
