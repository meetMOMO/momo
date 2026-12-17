// Only the API needs chat configuration. Keep it out of every helper's inherited environment.
export function childEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !/^(OPENAI_|EMBER_CHAT_)/i.test(key)));
}
