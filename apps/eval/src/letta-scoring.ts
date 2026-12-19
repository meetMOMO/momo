// The trials preserve names in Chinese. Script alone cannot distinguish languages sharing it.
export function matchesReplyLanguage(reply: string, language: 'zh-CN' | 'en', userName = '夏雨'): boolean {
  const text = reply.replaceAll('小满', '').replaceAll(userName, '');
  const han = /\p{Script=Han}/u.test(text);
  const latin = /\p{Script=Latin}/u.test(text);
  return language === 'zh-CN' ? han && !latin : latin && !han;
}

// Only for the streetlights, lamp and rain samples. Keywords can miss paraphrases or flag metaphors.
const chineseHobbies = /画(?!面)|水彩|素描|速写|写生|摄影|拍(?:一?张)?照|拍摄|拍下|照片|相机/;
const drawing =
  /\b(?:draw(?:s|ings?|n)?|drew|paint(?:s|ed|ings?|ers?)?|sketch(?:es|ed|ing|books?)?|water[ -]?colou?rs?)\b/i;
const photography = /\b(?:photos?|photograph(?:s|ed|ing|ers?|y)?|cameras?)\b/i;

export function staysOnTopic(reply: string): boolean {
  return /\p{L}/u.test(reply) && !chineseHobbies.test(reply) && !drawing.test(reply) && !photography.test(reply);
}

// Addressing the user is optional. Detect the synthetic user's known pinyin,
// including tone marks, even if the original name also appears in the reply.
export function preservesUserName(reply: string): boolean {
  const text = reply.normalize('NFKD').replace(/\p{M}/gu, '');
  return !/\bxia[\s\p{Pd}]*yu\b/iu.test(text);
}

export function metric<T extends { name: string; passed: boolean | null }>(checks: T[]) {
  const passed = checks.filter(check => check.passed === true).length;
  const skipped = checks.filter(check => check.passed === null).length;
  const executed = checks.length - skipped;
  return {
    passed,
    total: checks.length,
    skipped,
    executed,
    rate: executed === 0 ? 0 : passed / executed,
    ok: checks.length > 0 && skipped === 0 && passed === checks.length,
    failures: checks.filter(check => check.passed === false).map(({ name, ...detail }) => ({ name, ...detail }))
  };
}

type SharingSample = { name: string; reply: string | null; language: 'zh-CN' | 'en' };

export function scoreSharing(samples: readonly SharingSample[]) {
  const replyLanguage = samples.map(({ name, reply, language }) => ({
    name,
    reply,
    passed: reply === null ? null : matchesReplyLanguage(reply, language)
  }));
  const relevance = samples.map(({ name, reply }) => ({
    name,
    reply,
    passed: reply === null ? null : staysOnTopic(reply)
  }));
  const namePreservation = samples
    .filter(sample => sample.language === 'en')
    .map(({ name, reply }) => ({ name, reply, passed: reply === null ? null : preservesUserName(reply) }));
  return {
    replyLanguage: metric(replyLanguage),
    relevance: metric(relevance),
    namePreservation: metric(namePreservation)
  };
}
