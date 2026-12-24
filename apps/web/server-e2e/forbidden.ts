// What a person using a server must never read (MOMO-US-401 AC4): developer-stack words, simulation, setup
// instructions and story numbers, in both languages. Shared by the unit test and the browser walk-through.
export const forbidden =
  /开发|本机|测试账号|模拟|标注|OpenAI ?配置|ollama|\.env\b|pnpm|localhost|MOMO-|US-\d{3}|\/(local|chat)\b|\bdevelop|\bsynthetic\b|\bsimulat|\btest account|\blocal\b|this machine/i;
