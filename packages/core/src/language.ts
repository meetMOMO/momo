// A reply language is a per-turn decision, never an account or region setting.
export type ReplyLanguage = 'zh-CN' | 'en';
const request =
  /(?:^|[。！？!?.,，;；\n])\s*(?:(?:(?:(?:请|麻烦|可以|能否|能不能)\s*)?用(英文|英语|简体中文|中文|汉语)(?:(?:跟|和)?我?(?:回答|回复|说|交流|聊)))|(?:(?:(?:please|can you|could you|would you)(?:\s+please)?\s*)?(?:reply|respond|answer|speak)\s+in\s+(english|(?:simplified )?chinese)\b))[。！!.,，?？:：\s]*/iu;

// Remove only a standalone language request for matching direct questions. The
// original message is still used for screening, storage, generation and facts.
export function questionText(input: string) {
  return input.trim().replace(request, ' ').trim();
}
// An opening quote after the last closing one never closes. Each used to be searched to the end of the text, for this
// message and eight earlier ones, and everybody else on the server waited. As a closing quote it starts no search.
function endOpenQuotes(text: string) {
  for (const [open, close] of [
    ['“', '”'],
    ['「', '」']
  ] as const) {
    const end = text.lastIndexOf(close) + 1;
    text = text.slice(0, end) + text.slice(end).replaceAll(open, close);
  }
  return text;
}
function signal(input: string): ReplyLanguage | undefined {
  const text = endOpenQuotes(input.normalize('NFKC'))
    .replace(/```[\s\S]*?```|`[^`\n]+`|https?:\/\/\S+|“[^”]*”|「[^」]*」|"[^"\n]*"/gu, ' ')
    .trim();
  const match = text.match(request);
  if (match) return /^(?:英语|英文|english)$/i.test(match[1] ?? match[2]!) ? 'en' : 'zh-CN';
  if (/^(?:ok(?:ay)?|hmm+|uh|嗯+|哦+|好|好吧)[\p{P}\s]*$/iu.test(text)) return;
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = text.match(/\b[a-z]+(?:['’][a-z]+)?\b/gi) ?? [];
  const englishCue =
    /\b(?:i|i'm|im|my|me|you|your|we|they|hello|hi|hey|thanks?|please|what|how|can|could|like|love|enjoy|want|need|reply|answer|today|now|finally|got|home|continue|help|why|bye|goodbye|suicidal)\b/i.test(
      text
    );
  // A short English greeting or first-person clause can lead a mixed turn.
  // A long Chinese sentence containing one English word usually asks for a
  // Chinese reply, such as a translation or an explanation.
  const chineseDominant = han >= 3 && han >= words.length * 3 && words.length <= 2;
  if (chineseDominant && !/^(?:hello|hi|hey|thanks?|bye|goodbye)\b/i.test(text)) return 'zh-CN';
  if (englishCue && words.length) return 'en';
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
