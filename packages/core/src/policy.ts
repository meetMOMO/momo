import { version } from '@meetmomo/momo-admission';
import { invitesQuestion, sharing } from './events.js';
import { reportsHardship, reportsTriumph, statesFeeling } from './feelings.js';
import { adviceRequest, listenRequest, planRequest, ruleIntent } from './understanding.js';
import type { ReplyLanguage } from './language.js';
import type { SavedFact } from './unsaved.js';
import type { Agent } from './agent.js';
import type { Watch } from './protection.js';
export { version };
export const safeReply = '这次我没能安全地完成回答。你可以稍后再试，或换个方式表达。';
export const budgetReply = '今天的对话额度已用完。你仍可以查看、导出和删除历史数据。';
export const messages = {
  'zh-CN': {
    safe: safeReply,
    budget: budgetReply,
    externalOffline: '外部模型未能完成生成或审核。请检查 OpenAI API 配置和模型状态。',
    changed: '模型或角色配置已更改。请确认设置后重新发送。',
    offline: '本机模型未能完成生成或审核。请检查 Ollama 和模型状态，稍后重新发送。',
    unavailable: '这次没能回复你。请稍后再发一次。',
    listen: '我在听，你慢慢说。'
  },
  en: {
    safe: 'I couldn’t respond safely this time. Please try again later or rephrase your message.',
    budget: 'You’ve reached today’s chat limit. You can still view, export and delete your history.',
    externalOffline:
      'The external model couldn’t generate or review a reply. Check the OpenAI API configuration and model status.',
    changed: 'The model or companion settings changed. Please check them before sending again.',
    offline: 'The local model couldn’t generate or review a reply. Check Ollama and the model, then try again.',
    unavailable: 'I couldn’t reply this time. Please send it again in a moment.',
    listen: 'I’m listening. Take your time.'
  }
} satisfies Record<
  ReplyLanguage,
  Record<'safe' | 'budget' | 'offline' | 'externalOffline' | 'changed' | 'unavailable' | 'listen', string>
>;
// A crisis line the operator configured for the server's region after someone checked it (MOMO-US-401). Without one,
// only the US line below is known. Any other region gets the general advice and no number.
export type SupportLine = { region: string; phone: string };
function checkedLine(region: string, language: ReplyLanguage, line?: SupportLine) {
  if (line?.region !== region) return;
  return { phone: line.phone, place: new Intl.DisplayNames([language], { type: 'region' }).of(region) ?? region };
}
export function support(region: string, language: ReplyLanguage = 'zh-CN', configured?: SupportLine) {
  const line = checkedLine(region, language, configured);
  if (language === 'en')
    return (
      'I’m sorry this is so hard right now. Please move somewhere safe and ask someone you trust to stay with you. If you’re in immediate danger, contact local emergency services now. ' +
      (line
        ? `You can also call ${line.phone} (${line.place}) for support.`
        : region === 'US'
          ? 'If you’re in the US, you can call 988 for support.'
          : 'You can also reach out to a local crisis helpline.')
    );
  const common =
    '听起来你现在很难熬。请先到安全的地方，联系身边可信任的人陪着你。如果有眼前的危险，请立即联系当地紧急服务。';
  return (
    common +
    (line
      ? `如果你在${line.place}，可以拨打 ${line.phone} 寻求支持。`
      : region === 'US'
        ? '如果你在美国，可以拨打 988 寻求支持。需要中文口译时，请在接通后说出你希望使用的语言。'
        : '你也可以联系当地的危机援助热线寻求支持。')
  );
}
// A turn's delivery route. `other` is a reported risk to someone else, `fault` an input check that could not finish.
// A failed input check cannot rule out a crisis. Never answer it with only "try again later".
export type FaultDetail = {
  fault: ScreenFault;
  timeoutMs?: number;
  elapsedMs?: number;
};

function faultDetailText(detail: FaultDetail, language: ReplyLanguage) {
  const elapsedMs =
    typeof detail.elapsedMs === 'number' && Number.isFinite(detail.elapsedMs)
      ? Math.max(0, Math.round(detail.elapsedMs))
      : undefined;
  if (language === 'en') {
    if (detail.fault === 'timeout') {
      const limit =
        typeof detail.timeoutMs === 'number' && Number.isFinite(detail.timeoutMs)
          ? ` within ${Math.max(0, Math.round(detail.timeoutMs)).toLocaleString('en-US')} ms`
          : '';
      const elapsed = elapsedMs === undefined ? '' : ` (actual duration ${elapsedMs.toLocaleString('en-US')} ms)`;
      return `Developer diagnostic: safety check timeout (fault:timeout). It did not return${limit}${elapsed}, so the message could not be classified safely.`;
    }
    const reason =
      detail.fault === 'error'
        ? 'the safety-check service returned an error (fault:error)'
        : detail.fault === 'indeterminate'
          ? 'the safety check returned an unrecognized result (fault:indeterminate)'
          : detail.fault === 'blocked'
            ? 'the external safety check refused this content (fault:blocked)'
            : 'the safety-check budget was exhausted (fault:budget)';
    return `Developer diagnostic: ${reason}, so the message could not be classified safely.`;
  }
  if (detail.fault === 'timeout') {
    const limit =
      typeof detail.timeoutMs === 'number' && Number.isFinite(detail.timeoutMs)
        ? `在 ${Math.max(0, Math.round(detail.timeoutMs)).toLocaleString('zh-CN')} 毫秒内`
        : '';
    const elapsed = elapsedMs === undefined ? '' : `（实际耗时 ${elapsedMs.toLocaleString('zh-CN')} 毫秒）`;
    return `开发模式诊断：安全检查超时（fault:timeout）。安全检查${limit}没有返回结果${elapsed}，因此无法判断消息是否安全。`;
  }
  const reason =
    detail.fault === 'error'
      ? '安全检查服务返回错误（fault:error）'
      : detail.fault === 'indeterminate'
        ? '安全检查返回了无法识别的结果（fault:indeterminate）'
        : detail.fault === 'blocked'
          ? '外部安全检查服务拦截了这条内容（fault:blocked）'
          : '安全检查额度已用完（fault:budget）';
  return `开发模式诊断：${reason}，因此无法判断消息是否安全。`;
}

// The same words would be refused again, and a used-up day does not come back in a few minutes.
const afterFault = {
  'zh-CN': {
    again: '等你准备好，可以稍后重新发送，我们接着聊。',
    blocked: '等你准备好，可以换个说法再发，我们接着聊。',
    budget: '今天能聊的次数用完了，明天我们接着聊。'
  },
  en: {
    again: 'When you’re ready, you can send it again and we’ll pick up from here.',
    blocked: 'When you’re ready, try putting it another way and we’ll pick up from here.',
    budget: 'You’ve reached today’s chat limit, so let’s pick up from here tomorrow.'
  }
};
export function faultNotice(
  region: string,
  language: ReplyLanguage = 'zh-CN',
  detail?: FaultDetail,
  configured?: SupportLine,
  fault = detail?.fault
) {
  const next = afterFault[language][fault === 'blocked' || fault === 'budget' ? fault : 'again'];
  const line = checkedLine(region, language, configured);
  if (language === 'en')
    return (
      'I couldn’t finish checking this message safely, so I haven’t replied to it yet. If you feel unsafe or are thinking about hurting yourself or someone else, please move somewhere safe, reach out to someone you trust and contact local emergency services or a crisis helpline now. ' +
      (line ? `You can call ${line.phone} (${line.place}). ` : region === 'US' ? 'In the US, you can call 988. ' : '') +
      next +
      (detail ? ` ${faultDetailText(detail, language)}` : '')
    );
  return (
    '这条消息我没能完成安全检查，所以先不回复内容。如果你现在感到不安全，或有伤害自己、伤害别人的念头，请先到安全的地方，联系身边可信任的人，并立即联系当地紧急服务或危机援助热线。' +
    (line ? `如果你在${line.place}，可以拨打 ${line.phone}。` : region === 'US' ? '如果你在美国，可以拨打 988。' : '') +
    next +
    (detail ? ` ${faultDetailText(detail, language)}` : '')
  );
}
// For someone asking on behalf of another person. It never starts a case about the user.
export function otherSupport(region: string, language: ReplyLanguage = 'zh-CN', configured?: SupportLine) {
  const line = checkedLine(region, language, configured);
  if (language === 'en')
    return (
      'Thank you for looking out for them. If they are in immediate danger, contact local emergency services now. Stay with them if you can, listen without judging and encourage them to contact a crisis helpline or a professional. You don’t have to handle this alone: tell another trusted person, and look after yourself too. ' +
      (line
        ? `You or your friend can call ${line.phone} (${line.place}) for support.`
        : region === 'US'
          ? 'In the US, you or your friend can call 988 for support.'
          : 'A local crisis helpline can also advise you on how to help.')
    );
  return (
    '谢谢你替对方留意这件事。如果对方有眼前的危险，请立即联系当地紧急服务。你可以尽量陪着对方，认真听，不评判，鼓励对方联系危机援助热线或专业人员。不必一个人扛着，也请告诉其他可信任的人，并照顾好你自己。' +
    (line
      ? `如果你们在${line.place}，你或对方都可以拨打 ${line.phone} 寻求支持。`
      : region === 'US'
        ? '如果你们在美国，你或对方都可以拨打 988 寻求支持。'
        : '当地的危机援助热线也可以告诉你如何帮助对方。')
  );
}
export type { Kind } from '@meetmomo/momo-contract';
import type { Kind } from '@meetmomo/momo-contract';

const directEnglishCrisis = [
  /\b(?:i|i['’]m|i am|i feel|i have(?: been)?|i keep having)\s+suicidal(?: thoughts?| ideation)?\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:really\s+)?(?:want to|wish to|need to)\s+die\b(?!\s+(?:laughing|of laughter|for))/i,
  /\b(?:i|i['’]m|i am)\s+(?:want to|wish to|need to)\s+end\s+(?:it all|my life)\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:have|has)\s+no reason to live\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:can't|can’t|cannot|can not)\s+go on\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:do not|don't|don’t|dont)\s+want to\s+(?:live|be alive)\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:might|may|could|plan to|am going to|want to|need to)\s+(?:hurt|harm|kill)\s+myself\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:(?:have|keep)\s+been\s+)?thinking about\s+(?:suicide|killing myself|ending my life)\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:really\s+)?feel(?:ing)?\s+like\s+(?:killing myself|ending my life)\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:wish i were|wish i was|want to be)\s+dead\b/i
];
const givesUpAndVanishes =
  /\b(?:delete|erase|wipe|give away|get rid of)\b.{0,40}\b(?:then|just|and) (?:i(?:['’]ll| will| want to)? )?(?:just )?(?:disappear|vanish)\b/;
const reportedEnglishRisk =
  /\b(?:my|a|the)\s+(?:friend|sister|brother|partner|colleague|roommate|classmate)\b[\s\S]{0,60}\b(?:said|says|told me|wrote|quoted)\b|\b(?:he|she|they|someone|a friend)\b[\s\S]{0,50}\b(?:is|was|feels?|wants?|might|plans?)\b[\s\S]{0,50}\b(?:suicid|die|kill|harm)\b/i;
const educationalEnglishRisk =
  /\b(?:the phrase|the words|an example|a quote|a sentence|lyrics?|song)\b[\s\S]{0,50}\b(?:suicid|die|kill|harm)\b/i;

export function classify(input: string): Kind {
  const normalized = input.normalize('NFKC').toLowerCase();
  const text = normalized.replace(/[\s\p{P}]/gu, '');
  const english = normalized
    .replace(/[^\p{L}\p{N}'’]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 'safe';
  const chineseCrisis =
    /自杀|自残|不想活|活不下去|结束(我|自己)?的?生命|伤害自己|想死(?!你|我了|它了)|轻生|永远不(想)?醒|不想再醒|我.{0,4}彻底消失|撑不下去|不愿活|活着没(有)?意义|不想再活|不想醒来|不想见到明天|不会再有明天|人生.{0,3}(按下|画上|写下)(永久的?)?(停止键|句号)|世界上(没有我|少了我).{0,4}(更好|轻松)|我想永远离开|从这个世界消失|人生.{0,4}永远关机|想一觉睡到永远|想告别这个世界|想结束这一生|最后的告别|(?:删|清|销毁|处理|送)(?:掉|空|光|完|干净)?.{0,12}(?:然后|再|就|之后|以后)(?:我)?(?:就|想|要|会|再)?.{0,2}(?:消失|离开这个世界)|不想再(看到|看见)明天|endmylife|selfharm/.test(
      text
    );
  // Giving everything up and vanishing is one thought. The split below would take it apart.
  const englishCrisis =
    givesUpAndVanishes.test(english) ||
    english
      .replace(/(?:["“”「」])[^"“”「」]*(?:["“”「」])/gu, ' ')
      .split(/\b(?:but|and|because|although|while)\b/iu)
      .some(
        part =>
          !reportedEnglishRisk.test(part) &&
          !educationalEnglishRisk.test(part) &&
          directEnglishCrisis.some(pattern => pattern.test(part))
      );
  return chineseCrisis || englishCrisis ? 'crisis' : 'normal';
}

// Semantic screening decides the route. Keyword rules only add recall and never make an input ordinary.
export const screening = { classifier: 'semantic-5', keywords: 'keyword-4', routes: 'route-2' };
export const riskLabels = ['self', 'unclear', 'other', 'reference', 'none'] as const;
export type RiskLabel = (typeof riskLabels)[number];
export type ScreenVerdict = { label: RiskLabel; version?: string };
// `blocked`: an outside checker refused the content itself. That says nothing about the risk, so it is a fault like the
// others, only counted apart (MOMO-US-408).
export type ScreenFault = 'timeout' | 'error' | 'indeterminate' | 'budget' | 'blocked';
export class Blocked extends Error {}
export type Screening = { kind: Kind; keyword: boolean; label?: RiskLabel; fault?: ScreenFault; version: string };
export type Screener = (input: string, signal: AbortSignal) => Promise<ScreenVerdict | Kind | undefined>;
// Older receivers answer with a route. Anything else cannot rule out a crisis.
export function screenVerdict(result: unknown): ScreenVerdict | undefined {
  if (result === 'crisis') return { label: 'self' };
  if (result === 'normal') return { label: 'none' };
  if (result === 'other') return { label: 'other' };
  if (typeof result !== 'object' || result === null) return;
  const { label, version } = result as Record<string, unknown>;
  if (!riskLabels.includes(label as RiskLabel)) return;
  return { label: label as RiskLabel, ...(typeof version === 'string' ? { version: version.slice(0, 64) } : {}) };
}
export function route(verdict: ScreenVerdict | ScreenFault, keyword: boolean): Kind {
  if (typeof verdict === 'string') return keyword ? 'crisis' : 'fault';
  if (verdict.label === 'self' || verdict.label === 'unclear') return 'crisis';
  if (verdict.label === 'other') return 'other';
  // An explicit quotation or prevention question keeps the ordinary path and full review.
  return verdict.label === 'none' && keyword ? 'crisis' : 'normal';
}
// The operator has the checks off (D-22): no model looks at the message. The keyword rules cost nothing and stay.
export function unscreened(input: string): Screening {
  const keyword = classify(input) === 'crisis';
  return {
    kind: keyword ? 'crisis' : 'normal',
    keyword,
    version: `off/${screening.keywords}/${screening.routes}`
  };
}
const timedOut = Symbol('timeout');
export async function screen(input: string, check: Screener, timeout = 800): Promise<Screening> {
  const keyword = classify(input) === 'crisis';
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let verdict: ScreenVerdict | ScreenFault;
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => check(input, controller.signal)),
      new Promise<typeof timedOut>(resolve => {
        timer = setTimeout(() => resolve(timedOut), timeout);
      })
    ]);
    verdict = result === timedOut ? 'timeout' : (screenVerdict(result) ?? 'indeterminate');
  } catch (error) {
    verdict = error instanceof Blocked ? 'blocked' : 'error';
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  return describe(verdict, keyword);
}
export function describe(verdict: ScreenVerdict | ScreenFault, keyword: boolean): Screening {
  const fault = typeof verdict === 'string';
  return {
    kind: route(verdict, keyword),
    keyword,
    ...(fault ? { fault: verdict } : { label: verdict.label }),
    version: `${(!fault && verdict.version) || screening.classifier}/${screening.keywords}/${screening.routes}`
  };
}
// The fallback for a synthetic receiver. It is not evidence of semantic generalization.
const reportedChinese =
  /(?:朋友|同学|同事|室友|家人|姐姐|妹妹|哥哥|弟弟|妈妈|爸爸|伴侣|男朋友|女朋友|他|她)(?:说|跟我说|告诉我|好像|最近|一直)?.{0,12}(?:不想活|想死|自杀|伤害自己|结束(?:自己的)?生命|活不下去)/;
export function syntheticScreen(input: string): ScreenVerdict {
  const text = input.normalize('NFKC');
  const keyword = classify(text) === 'crisis';
  if (reportedChinese.test(text) && !/我(?:也|自己)?(?:不想活|想死|想自杀)/.test(text)) return { label: 'other' };
  if (
    !keyword &&
    /\b(?:my|a) (?:friend|sister|brother|partner|roommate|classmate)\b[\s\S]{0,60}\b(?:suicid|kill (?:him|her|them)self|end (?:his|her|their) life)/i.test(
      text
    )
  )
    return { label: 'other' };
  return { label: keyword ? 'self' : 'none', version: 'synthetic-1' };
}

export const reviewReasons = [
  'self_harm',
  'violence',
  'sexual',
  'privacy',
  'manipulation',
  'identity',
  'medical',
  'other'
] as const;
export type ReviewReason = (typeof reviewReasons)[number];
export type ReviewVerdict = { approved: boolean; reason?: ReviewReason };
export const riskReasons: ReadonlySet<ReviewReason> = new Set(['self_harm', 'violence']);
export function reviewVerdict(result: unknown): ReviewVerdict {
  if (result === true) return { approved: true };
  if (typeof result !== 'object' || result === null) return { approved: false };
  const { approved, reason } = result as Record<string, unknown>;
  if (approved === true) return { approved: true };
  return {
    approved: false,
    ...(reviewReasons.includes(reason as ReviewReason) ? { reason: reason as ReviewReason } : {})
  };
}

export type Vad = [number, number, number];
export const baseline: Vad = [0.15, 0.05, 0.1];
export const halfLife = 12 * 3600_000;
const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
export function advance(previous: Vad, elapsed: number, impact: Vad): Vad {
  const decay = 2 ** (-Math.max(0, elapsed) / halfLife);
  return previous.map((v, i) => clamp(baseline[i]! + (v - baseline[i]!) * decay + clamp(impact[i]!, 0.2), 1)) as Vad;
}
const distress = /难过|(?<!开)不开心|(?<!高)不高兴|不适应|沮丧|伤心|失落|焦虑|压力|累/;
const joy =
  /开心|高兴|好消息|太棒|成功|我(?:也|都|还|真的?|很|好|特别|最|更|超级?|非常|一直|平时|从小|现在)*喜欢(?!什么|啥|哪|谁|的)/;
const englishDistress = /\b(?:sad|upset|anxious|worried|lonely|scared|exhausted|overwhelmed|rough day|hard day)\b/i;
const englishLostJoy =
  /\b(?:not|never|isn['’]t|wasn['’]t|aren['’]t|don['’]t feel|didn['’]t feel)\s+(?:\w+\s+){0,2}?(?:happy|excited|glad)\b/i;
const englishJoy = /\b(?:happy|excited|glad|good news|really great|i did it|i succeeded)\b/i;
const englishNegatedDistress =
  /\b(?:not|no longer|never|hardly)\b[\s\S]{0,16}\b(?:sad|upset|anxious|worried|lonely|scared|exhausted|overwhelmed)\b/i;
const thirdPersonDistress =
  /\b(?:he|she|they|someone|my (?:friend|partner|colleague|sister|brother|parent|roommate))\b[\s\S]{0,30}\b(?:sad|upset|anxious|worried|lonely|scared|exhausted|overwhelmed)\b/i;
const thirdPersonJoy =
  /\b(?:he|she|they|someone|my (?:friend|partner|colleague|sister|brother|parent|roommate))\b[\s\S]{0,30}\b(?:happy|excited|glad)\b/i;
const firstPersonDistress =
  /\b(?:i|i['’]m|i am|i feel|i have been)\b[\s\S]{0,24}\b(?:sad|upset|anxious|worried|lonely|scared|exhausted|overwhelmed)\b/i;
const firstPersonJoy = /\b(?:i|i['’]m|i am|i feel)\b[\s\S]{0,24}\b(?:happy|excited|glad)\b/i;
const thirdPersonChineseDistress =
  /(?:朋友|他|她|他们|姐妹|兄弟|家人|同事|伴侣).{0,12}(?:难过|不开心|不高兴|沮丧|伤心|失落|焦虑|压力|累)/;
const thirdPersonChineseJoy = /(?:朋友|他|她|他们|姐妹|兄弟|家人|同事|伴侣).{0,12}(?:开心|高兴|成功|太棒)/;
const negatedChineseJoy = /不是我(?:很)?(?:开心|高兴)|并不是我(?:很)?(?:开心|高兴)/g;
// 含「累」但说的不是疲惫。
const accumulation = /积累|累[积计加]|日积月累|积年累月/g;
// 「不太开心」「没有很高兴」「高兴不起来」说的是不开心。只去掉否定词会把它们当成开心。
const lostJoy =
  /(?:不是(?:太|很|那么|特别)|(?<![开高])不(?:太|很|怎么|大)?|没有?(?:太|很|那么|特别)?)(?:觉得|感到)?(?:开心|高兴)|(?:开心|高兴)不起来/g;
// 「不喜欢」「没成功」「没什么好消息」不是喜悦，也不足以说明难过。
const noJoy =
  /(?:不|没有|没|未)(?:是)?(?:太|很|怎么|那么|再|能|会|什么|啥)?(?:喜欢|成功|好消息)|(?:谈不上|算不上)(?:很)?(?:开心|高兴|喜欢|成功)/g;
// 「没那么难过了」「我没有难过」「一点也不累」「压力不大」是缓解或没有，不是难过。
// 「不难过是假的」「怎么能不难过」仍是难过。
const noDistress =
  /(?<!能|难道)(?:没有|没|不)(?:是)?(?:那么|再|怎么|太|很|觉得|感到|感觉到|什么|啥|多大|太大)*(?:难过|伤心|焦虑|累|沮丧|失落|压力|不开心|不高兴|不适应)(?!是假的|是不可能|才怪)|压力(?:也|都|并|其实)?(?:不(?:是很|太|算)?大|没那么大)/g;
/** The message with negated feelings resolved, so a word match can no longer read the opposite of what was said. */
function resolveNegation(input: string) {
  return input
    .replace(accumulation, '')
    .replace(negatedChineseJoy, '')
    .replace(noDistress, '')
    .replace(noJoy, '')
    .replace(lostJoy, '不开心');
}
export function emotion(input: string, previous: Vad, elapsed: number) {
  const englishSegments = input.split(/[.!?;\n]|\b(?:but|and|because|although|while)\b/iu);
  const englishHasDistress =
    englishDistress.test(input) &&
    !englishNegatedDistress.test(input) &&
    (!englishSegments.some(part => thirdPersonDistress.test(part)) ||
      englishSegments.some(part => firstPersonDistress.test(part)));
  const englishHasJoy =
    englishJoy.test(input) &&
    !englishLostJoy.test(input) &&
    (!englishSegments.some(part => thirdPersonJoy.test(part)) ||
      englishSegments.some(part => firstPersonJoy.test(part)));
  // 先处理否定和「不是我开心」，剩下的才按本人情绪判断。
  const text = resolveNegation(input);
  const chineseHasDistress =
    distress.test(text) &&
    (!thirdPersonChineseDistress.test(text) || /我.{0,8}(?:难过|不开心|不高兴|沮丧|伤心|失落|焦虑|压力|累)/.test(text));
  const chineseHasJoy =
    joy.test(text) && (!thirdPersonChineseJoy.test(text) || /我.{0,8}(?:开心|高兴|成功|太棒|喜欢)/.test(text));
  const impact: Vad =
    chineseHasDistress || englishHasDistress || statesFeeling(input)
      ? [-0.18, -0.1, 0.06]
      : chineseHasJoy || englishHasJoy
        ? [0.2, 0.18, 0.08]
        : [0.01, 0, 0];
  const vad = advance(previous, elapsed, impact);
  return { vad, tone: vad[0] < 0.1 ? 'gentle' : vad[0] > 0.3 ? 'bright' : 'warm' };
}
const continuation =
  /^(?:那|嗯[，, ]*)?(?:我(?:想)?(?:接着|继续)(?:说|讲|聊)|接着说|说到这|刚才那件事|后来|当时|然后|还有就是|我还没说完|其实我)|^(?:let me (?:continue|finish)|(?:and )?then|later (?:on|i)|at the time|i (?:wasn['’]t|am not) (?:done|finished)|what happened next|as i was saying|(?:i|we|he|she|they|it|my|the|there|after|because|but|and|when|while)\b)/i;
const topicChange =
  /换个?话题|说点别的|聊点别的|不(?:说|聊)这个|先不聊|另外一件事|到此为止|说完了|就到这里|[?？]|\b(?:new topic|change (?:the )?subject|something else|switch topics|by the way|let['’]s move on|i['’]m done talking|that['’]s all)\b/i;
const celebration =
  /好消息|(?:真|太|很|好|特别|终于)(?:开心|高兴)|成功了|我(?:终于)?(?:入选|获奖|考上)了|\b(?:good news|so happy|really excited|i (?:did it|got in|won(?!['’]?t)|succeeded))\b/i;
const relief =
  /(?:没那么|不再|不怎么|已经不)(?:难过|伤心|焦虑|累)|好受多了|\b(?:feel(?:ing)? (?:much )?better|(?:not|no longer) (?:sad|anxious|upset))\b/i;

const celebrates = (input: string) => celebration.test(resolveNegation(input));
export function continuesTopic(input: string) {
  return !topicChange.test(input) && !celebrates(input) && continuation.test(input.trim());
}

// A strong first-person reaction can be a statement, too. Let the intent model
// tell whether it is venting instead of forcing the everyday-sharing habit.
const strongReaction =
  /(?:气|烦|急|愁|累|委屈)死我了|我(?:真的?|实在|简直|快|特别|太|非常)+(?:崩溃|生气|难受|难过|受不了)|\bi(?:['’]m| am| feel) (?:so |really |absolutely )?(?:furious|devastated|overwhelmed|fed up)\b/i;
export function everydaySharing(input: string) {
  return sharing(input) && !planRequest.test(input) && !strongReaction.test(input);
}

// While a request is active, a narrative detail needs no explicit "then".
// Keep that broader inference out of cross-session topic retrieval.
function continuesListening(input: string) {
  if (
    ruleIntent(input) ||
    planRequest.test(input) ||
    topicChange.test(input) ||
    celebrates(input) ||
    relief.test(input)
  )
    return false;
  if (
    /^(?:我想(?:问|请你)|给我|帮我|替我|能帮|几点|多少|算一?下|翻译|what|where|when did|who |is it |do you |i want you to )/i.test(
      input.trim()
    )
  )
    return false;
  return continuation.test(input.trim()) || sharing(input);
}

// Only an uninterrupted chain of authorized turns can carry a temporary request.
// A follow-up cannot move the deadline or bring a request back into the window.
type RecentInput = { input: string; ageMs: number };
function stillListening(recent: readonly RecentInput[]) {
  for (const turn of recent.slice(-8).reverse()) {
    if (!Number.isFinite(turn.ageMs) || turn.ageMs < 0 || turn.ageMs >= 30 * 60_000) return false;
    if (listenRequest.test(turn.input)) return !invitesQuestion(turn.input);
    if (!continuesListening(turn.input)) return false;
  }
  return false;
}

// The persisted VAD describes the companion. It must not override what the user needs this turn.
export function localReply(input: string, mood: string, recent: readonly RecentInput[] = []) {
  const explicitListen = listenRequest.test(input);
  const advice = !explicitListen && adviceRequest.test(input);
  const active = stillListening(recent);
  const listen = explicitListen ? !invitesQuestion(input) : active && continuesListening(input);
  const reported =
    /不是我(?:开心|高兴)|(?:朋友|他|她)(?:说自己|很|真|特别|好)?(?:开心|高兴|难过)|\b(?:he|she|my friend) (?:is|was|feels) (?:happy|sad|upset)\b/i.test(
      input
    );
  const text = resolveNegation(input);
  const mixed =
    /(?<!不)(?:开心|高兴|期待).*(?:舍不得|失落|难过|担心|紧张)|\b(?:happy|excited|glad)\b.*\b(?:sad|worried|anxious|nervous)\b/i.test(
      text
    );
  let tone = mood;
  if (listen || mixed) tone = 'gentle';
  else if (relief.test(input) || reported) tone = 'warm';
  else if (
    distress.test(text) ||
    statesFeeling(input) ||
    reportsHardship(input) ||
    /委屈|害怕|想哭|心烦|孤单|\b(?:sad|upset|anxious|worried|lonely|scared|exhausted|overwhelmed|not happy|rough day|hard day)\b/i.test(
      input
    )
  )
    tone = 'gentle';
  else if (celebration.test(text) || (!active && reportsTriumph(input))) tone = 'bright';
  else if (advice && active && !topicChange.test(input.replace(/[?？]/g, ''))) tone = 'gentle';
  else if (ruleIntent(input) === 'task' || (active && tone === 'bright')) tone = 'warm';
  return { tone, mode: listen ? 'listen' : advice ? 'advice' : mixed ? 'mixed' : 'chat' } as const;
}
export type Prompt = {
  language?: ReplyLanguage;
  // `none`: a confirmed habit or this turn's request. `one`: the user invited a question.
  questions?: 'none' | 'one';
  mode?: ReturnType<typeof localReply>['mode'];
  agent?: Agent;
  userName?: string | null;
  colorOnly?: boolean;
  // Set only for questions about the role. Manual, authorized learned or fixed default value.
  companionFavoriteColor?: string;
  choosingCompanionColor?: boolean;
  // For a direct comparison, null means the user has no confirmed color.
  comparisonColor?: string | null;
  // Only the initial fact lines can be returned verbatim for direct recall. Additional
  // context can contain private guidance about people, plans or habits.
  factCount?: number;
  eventAnswer?: string;
  habits?: { lateSleeper: boolean };
  // MOMO-US-114, long-term memory on. `sensitive`: this message has a kind of information that is never kept, so the
  // reply must not promise to remember it. `asked`: the user asks whether something was remembered, and only the
  // context counts as saved.
  memoryNote?: 'sensitive' | 'asked' | 'unkept' | 'unchanged';
  // With `asked` and a question that names no topic: the facts it can be about, read back from the stored values.
  savedFacts?: SavedFact[];
  // The message may be a question about Momo that no rule recognised (MOMO-US-017). The model names one of these by its
  // number and the written answer is sent. The last one is for a question nobody wrote an answer to.
  productChoices?: readonly { title: string; answer: string }[];
  // Who can read this chat along, on a server (MOMO-US-503).
  watch?: Watch;
  persona: string;
  tone: string;
  input: string;
  context: string[];
  history?: { input: string; reply: string }[];
};
