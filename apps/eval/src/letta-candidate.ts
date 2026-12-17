type Candidate = { raw: 'SKIP' | 'LESS_QUESTIONS' | 'INVALID'; propose: boolean };

// Match the entire request, not keywords inside a quote, condition or second command.
const english =
  /^(?:from now on|in future|going forward),? when i share (?:everyday moments|little things|daily updates),? (?:please )?(?:ask fewer (?:follow-up )?questions|(?:do not|don['’]t) (?:always )?end (?:every reply|your replies) with a question)[.!]?$/i;

function chinese(text: string) {
  // Chinese can omit 我 in a direct request, but cannot substitute another speaker.
  const scope = text.match(
    /^(?:(?:以后|今后|从今往后)[，,]? *我?(?:每次)?|我(?:以后|今后|每次)|每次我?)(?:分享(?:生活小事|日常小事|小事|日常)|聊日常)(?:时|的时候)?[，,]? */
  );
  if (!scope) return false;
  const request = text
    .slice(scope[0].length)
    .replace(/^(?:我?希望你?|请你?|你)/, '')
    .replace(/[。！.!]$/, '');
  const fewer = /^少(?:追问我?|问我?(?:几个)?问题)$/;
  const avoid =
    /^(?:别|不要|不用|避免)(?:每次都?|总是?)?(?:追问我?|(?:在最后)?反问我?|[用以](?:问题|问句)(?:结尾|收尾))$/;
  return fewer.test(request) || avoid.test(request);
}

export function candidate(input: string, reply: string): Candidate {
  const raw = reply.trim();
  if (raw !== 'LESS_QUESTIONS') return { raw: raw === 'SKIP' ? raw : 'INVALID', propose: false };
  const text = input.trim();
  return { raw, propose: english.test(text) || chinese(text) };
}
