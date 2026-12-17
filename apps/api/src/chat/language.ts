// A reply language is a per-turn decision, never an account or region setting.
export type ReplyLanguage = 'zh-CN' | 'en';
const request =
  /(?:^|[。！？!?.,，;；\n]\s*)(?:(?:请|麻烦)?用(英文|英语|简体中文|中文|汉语)(?:回答|回复|说|交流|聊)|(?:please\s+)?(?:reply|respond|answer|speak)\s+in\s+(english|(?:simplified )?chinese)\b)[。！!.,，:：\s]*/iu;

// Remove only a standalone language request for matching direct questions. The
// original message is still used for screening, storage, generation and facts.
export function questionText(input: string) {
  return input.trim().replace(request, ' ').trim();
}
function signal(input: string): ReplyLanguage | undefined {
  const text = input
    .normalize('NFKC')
    .replace(/```[\s\S]*?```|`[^`\n]+`|https?:\/\/\S+|“[^”]*”|「[^」]*」|"[^"\n]*"/gu, ' ')
    .trim();
  const match = text.match(request);
  if (match) return /^(?:英语|英文|english)$/i.test(match[1] ?? match[2]!) ? 'en' : 'zh-CN';
  if (/^(?:ok(?:ay)?|hmm+|uh|嗯+|哦+|好|好吧)[\p{P}\s]*$/iu.test(text)) return;
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = text.match(/\b[a-z]+(?:['’][a-z]+)?\b/gi) ?? [];
  if (han && (han >= words.length || words.length < 3)) return 'zh-CN';
  if (
    words.length >= 2 ||
    /^(?:hi|hello|thanks|yes|no|continue|help|hey|why|bye|goodbye|suicidal)[\p{P}\s]*$/iu.test(text)
  )
    return 'en';
}

export function replyLanguage(input: string, recent: readonly { input: string }[] = []): ReplyLanguage {
  const current = signal(input);
  if (current) return current;
  // Caller supplies only the contiguous, authorized tail of this conversation.
  for (let i = recent.length - 1; i >= 0; i--) {
    const prior = signal(recent[i]!.input);
    if (prior) return prior;
  }
  return 'zh-CN';
}
