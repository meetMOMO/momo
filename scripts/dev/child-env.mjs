// Only the API needs chat configuration. Keep it out of every helper's inherited environment.
export function childEnv(env = process.env) {
  const chat =
    /^(?:OPENAI|MOMO_CHAT|MOMO_REPLY|MOMO_SAFETY|MOMO_ASR|MOMO_INTENT|MOMO_RECALL|MOMO_APPLE|MINIMAX|BAILIAN_TTS)_/i;
  return Object.fromEntries(Object.entries(env).filter(([key]) => !chat.test(key)));
}
