import { defaultModel, defaultOrigin, endpointProblem, readKeepAlive } from '@meetmomo/momo-llm';

// Which model proposes people and traits (MOMO-US-110, 111). Without one, only rules do. On a server it is always the
// Qwen that already checks these messages, so this step sends them nowhere new (D-19). The developer stack names its
// own Ollama. Accuracy comes first (D-08), so a developer machine may allow a longer timeout.
export function extractionSettings(env: NodeJS.ProcessEnv, server: boolean) {
  const read = (name: string) => env[name]?.trim() || undefined;
  const problems: string[] = [];
  const model = read('MOMO_EXTRACT_MODEL');
  if (!model) return { problems };
  const origin = server ? read('MOMO_SAFETY_BASE_URL') : (read('MOMO_OLLAMA_ORIGIN') ?? defaultOrigin);
  const chatModel = server ? read('MOMO_SAFETY_MODEL') : (read('MOMO_OLLAMA_MODEL') ?? defaultModel);
  if (!origin) problems.push('人物和习惯识别缺 MOMO_SAFETY_BASE_URL，它和安全检查用同一个千问');
  else if (server && endpointProblem(origin, true))
    problems.push('人物和习惯识别的 MOMO_SAFETY_BASE_URL 只能填本机或内网服务的地址，不带路径、账号或参数');
  if (!chatModel) problems.push('人物和习惯识别缺 MOMO_SAFETY_MODEL，它决定要不要给聊天让路');
  if (!origin || !chatModel || problems.length) return { problems };
  const timeout = Number(read('MOMO_EXTRACT_TIMEOUT_MS'));
  return {
    problems,
    settings: {
      origin: server ? new URL(origin).origin : origin,
      model,
      chatModel,
      timeoutMs: Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 120000 ? timeout : undefined,
      // The same as the API asks for. Whoever used the model last decides how long it stays.
      keepAlive: server ? readKeepAlive(read('MOMO_OLLAMA_KEEP_ALIVE') ?? '-1') : undefined,
      trial: env.MOMO_UNDERSTAND_TRIAL === 'true'
    }
  };
}
