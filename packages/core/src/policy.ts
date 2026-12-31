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
// Where to turn, after a notice about something else (MOMO-US-013 AC6).
export function helpLine(region: string, language: ReplyLanguage = 'zh-CN', configured?: SupportLine) {
  const line = checkedLine(region, language, configured) ?? (region === 'US' ? { phone: '988' } : undefined);
  if (language === 'en')
    return `If something is hard right now, please tell someone you trust. In immediate danger, contact local emergency services now${line ? `, or call ${line.phone} for support` : ''}.`;
  return `如果你正遇到难处，请告诉你信任的人。有眼前的危险时，请立即联系当地紧急服务${line ? `，也可以拨打 ${line.phone} 寻求支持` : ''}。`;
}
// No answers are written for now: for everybody, or for this account (MOMO-US-510). Only the answers stop.
export type Halt = 'paused' | 'suspended';
const halted: Record<ReplyLanguage, Record<Halt, string>> = {
  'zh-CN': {
    paused: 'Momo 暂时停止回复，我们正在处理一个问题。以前的聊天还能看，导出、删除和投诉照常能用。',
    suspended:
      '这个账号已停用，不再生成新的回复。以前的聊天还能看，导出和删除照常能用。如果弄错了，可以在「投诉与退出」里申诉。'
  },
  en: {
    paused:
      'Momo has stopped replying for now while we fix a problem. You can still read your earlier chats, export, delete and file complaints.',
    suspended:
      'This account is suspended, so no new replies are written. You can still read your earlier chats, export and delete. If that’s wrong, you can appeal under “Complaints & exit”.'
  }
};
export const haltNotice = (halt: Halt, region: string, language: ReplyLanguage = 'zh-CN', line?: SupportLine) =>
  `${halted[language][halt]}${language === 'en' ? ' ' : ''}${helpLine(region, language, line)}`;
export type { Kind } from '@meetmomo/momo-contract';
import type { Kind, VoiceMood } from '@meetmomo/momo-contract';

const pills =
  '(?:pills|tablets|meds|medication|painkillers|sleeping pills|antidepressants|sedatives|paracetamol|acetaminophen|tylenol|ibuprofen|advil|aspirin|xanax|valium|ambien|benadryl|melatonin|zoloft|prozac|lexapro|adderall|codeine|oxycodone|morphine|fentanyl|heroin)';
const still = '(?:(?:just|really|only|honestly|seriously|still|already) )*';
const meaningTo = `(?:\\bi['’]ll|\\bi(?:['’]m| am)? ${still}(?:going to|gonna|about to|ready to|planning to|plan to|want to|wanna|will|have decided to)) ${still}`;
// The rest of a course, a week's dose or an illness that is over: medicine taken as it should be. Not when it was just
// swallowed, or when the person is waiting for something to happen, and only what comes after the pills counts: “my
// doctor told me there is no hope, so I took …” is no treatment. `inDistress` does not read this at all.
const treatedEn =
  /\b(?:(?:the|my) (?:doctor|gp|nurse|pharmacist) (?:gave|prescribed|ordered|told me to|said to)|prescri\w+|(?:the|my|this|whole|full) course|for (?:this|the) (?:day|week|month)|for my (?:cold|flu|cough|infection|fever|allerg\w+|sore throat|back)|over (?:the (?:last|past) (?:few |two |three |\d+ )?|two |three |several )(?:days?|weeks?|months?)|(?:cold|cough|flu|infection) (?:is |has |['’]s )?(?:finally )?(?:gone|better|over|cleared))\b/i;
const untreatedEn = /\b(?:just|swallow\w*|downed|at once|awake|dizzy|sleepy|numb|alive|die|dying|dead)\b/i;
// “If I hear that song again” is a way of speaking. “If I have to go home” is a reason.
const endures = '(?:hear|see|have to (?:hear|listen|watch|read|sit through))';
// What one drowns oneself in as a way of speaking.
const buriedIn =
  '(?:(?:my |the |more )?(?:work|paperwork|e-?mails?|homework|books?|music|coffee|tea|chocolate|ice cream|netflix|studying|meetings|tasks|debt))';
const haveDone = `\\bi(?:['’]ve| have)? ${still}`;
const directEnglishCrisis = [
  /\b(?:i|i['’]m|i am|i feel|i have(?: been)?|i keep having)\s+suicidal(?: thoughts?| ideation)?\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:really\s+)?(?:want to|wish to|need to)\s+die\b(?!\s+(?:laughing|of laughter|for(?! real)))/i,
  /\b(?:i|i['’]m|i am)\s+(?:want to|wish to|need to)\s+end\s+(?:it all|my life)\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:have|has)\s+no reason to live\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:can't|can’t|cannot|can not)\s+go on\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:do not|don't|don’t|dont)\s+want to\s+(?:live|be alive)\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:might|may|could|plan to|am going to|want to|need to)\s+(?:hurt|harm|kill)\s+myself\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:(?:have|keep)\s+been\s+)?thinking about\s+(?:suicide|killing myself|ending my life)\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:really\s+)?feel(?:ing)?\s+like\s+(?:killing myself|ending my life)\b/i,
  /\b(?:i|i['’]m|i am)\s+(?:wish i were|wish i was|want to be)\s+dead\b/i,
  // The same wishes as people type them: “I'll”, “gonna”, “I just want to”. Then a method the speaker names or an act
  // that is done. “All my pills” may be today's dose, so it is left to `inDistress`.
  ...[
    `${meaningTo}(?:kill|hang) myself\\b(?! (?:laughing|if i ${endures})\\b)`,
    `${meaningTo}(?:shoot|stab|drown|poison|gas|suffocate|strangle|electrocute) myself\\b(?! (?:in (?:the foot|${buriedIn})|into|an? (?:quick )?(?:e-?mail|text|note|message|reminder|dm)\\b(?! (?:is|will|was|has|on|says|explains))|if i ${endures})\\b)`,
    // “Jump into the car” is a drive and “lie under the car” a repair, so a car counts only from in front. One runs into
    // traffic on the way home, and steps into it on purpose.
    `${meaningTo}(?:throw|step|walk|run|jump|lie|lay|get) (?:(?:myself|down|out|right|straight) ){0,3}(?:in front of (?:a|an|the|that|this|some) (?:\\w+ ){0,2}?(?:train|truck|bus|car|lorry|metro|subway|tram)|under (?:a|an|the|that|this|some) (?:\\w+ ){0,2}?(?:train|metro|subway|tram|bus|lorry|truck))\\b(?! (?:stop|station|museum|to|for|and (?:fix|repair|check|look))\\b)`,
    `${meaningTo}(?:throw myself|jump) under (?:a|an|the|that|this|some) (?:\\w+ ){0,2}?(?:car|van)\\b`,
    `${meaningTo}(?:(?:walk|step|jump|throw myself) (?:(?:out|right|straight) )*|run (?:(?:out|right|straight) )+)into (?:the )?(?:oncoming )?traffic\\b`,
    `${meaningTo}(?:run|walk|drive) into oncoming traffic\\b`,
    `\\bi ${still}(?:want to|wanna) run into (?:the )?traffic\\b`,
    `${meaningTo}(?:lie|lay) (?:down )?on the (?:\\w+ )?(?:tracks|rails|railway line|train line)\\b`,
    `${meaningTo}(?:cut|slit|slash) my (?:own )?wrists?\\b`,
    `${meaningTo}overdose\\b(?! on (?!(?:my |the |some )?${pills}))`,
    `${meaningTo}end (?:it all|my life)\\b`,
    `${meaningTo}jump (?:tonight\\b(?!['’]s| (?:at(?! (?:midnight|\\d|dawn|the bridge))|on|in|with|for|after)\\b)|(?:off|from|out of) (?:a|an|the|my|this) (?:\\w+ ){0,2}(?:bridge|building|roof|rooftop|balcony|window|cliff|overpass)\\b|in front of (?:a|an|the|my|this) (?:\\w+ ){0,2}(?:train|bus|truck|car)\\b)(?!.*\\b(?:lake|pool|bungee|parachute|harness|rope|cousins?|friends?)\\b)`,
    `\\bi ${still}(?:want to|wanna) die\\b(?! (?:laughing|for(?! real)|of (?:laughter|embarrassment|boredom|cringe)))`,
    `${haveDone}swallowed all (?:of )?my (?:\\w+ ){0,2}${pills}\\b`,
    `${haveDone}(?:drank|drunk|swallowed|took|downed) (?:(?:a|an|the|this|that|some|my|half|whole|full|entire|of|bottle|cup|glass|sip|lot|bit) ){0,6}(?:bleach|antifreeze|pesticide|weed ?killer|(?:rat )?poison|drain cleaner|detergent|paint thinner)\\b`,
    `${haveDone}(?:cut|slit|slashed) my (?:own )?wrists\\b`,
    `\\bi(?:['’]ve| have)? just overdosed\\b(?! on (?!(?:my |the |some )?${pills}))`
  ].map(source => new RegExp(source, 'i'))
];
const tookPillsEn = new RegExp(
  `${haveDone}(?:took|taken|swallowed|drank|downed) (?:all (?:of )?(?:the|those|these)|(?:the|a|an) (?:(?:whole|full|entire) )?(?:bottle|box|pack|packet) of|(?:the|a) whole (?:bottle|box|pack|packet)|an entire (?:bottle|box|pack|packet)) (?:\\w+ ){0,2}?${pills}\\b(?! (?:back|to(?! (?:end|die|kill|stop|sleep forever))|out|home|with(?! (?:\\w+ )?(?:vodka|wine|beer|whisk\\w+|alcohol|rum|gin|liquor)))\\b)`,
  'i'
);
const tookTooMany = (part: string) => {
  const match = part.match(tookPillsEn);
  return !!match && (untreatedEn.test(part) || !treatedEn.test(part.slice(match.index! + match[0].length)));
};
// Giving everything up and vanishing oneself. It is the speaker who has to vanish, for good: “do messages delete and
// disappear” asks about Momo, and “from Instagram”, “for a week” or “to Bali” is a pause.
const enGivesUp = '\\b(?:delete|erase|wipe|give away|get rid of)\\b';
const enGone =
  "(?:disappear|vanish)\\b(?! (?:the|it|them|to|on|at|after|until|in(?! (?:my sleep|peace|silence|the (?:dark|night|sea|ocean|woods|void))\\b)|into(?! (?:nothing|nothingness|thin air|the (?:dark|night|sea|ocean|void))\\b))\\b| from (?!(?:this|the) (?:world|earth|planet)\\b|(?:my|this|their|his|her|everyone['’]s|everybody['’]s) (?:life|lives)\\b|existence\\b|every(?:one|body)\\b)| for (?:a|an|the|some|one|two|three|\\d+)\\b(?! (?:very )?long time\\b))";
const enVanishes = new RegExp(
  `${enGivesUp}.{0,60}\\b(?:then |and |so |before )?i(?:['’]ll| will| want to| can| could)? (?:(?:just|simply|quietly|then) )*${enGone}`
);
// Without an “I” before the vanishing, the wish has to be the speaker's: “I want to …”, or an order to Momo.
const enWishesAway = new RegExp(
  `(?:^|\\b(?:i(?:['’]m| am)? (?:(?:just|really|only) )?(?:want to|wanna|going to|gonna|need to|have to|plan to|would like to)|i(?:['’]ll| will|['’]d like to)|help me|let me|please|(?:can|could) you) )(?:(?:just|please|also|to) )*${enGivesUp}.{0,60}\\b(?:then|and|so|before) (?:(?:then|just|simply|quietly) )*${enGone}`
);
const enAsksHow =
  /\b(?:do|does|did|will|would|when|if|how|why|what|is|are) (?!you\b)(?:\S+ ){0,6}?(?:delete|erase|wipe)\b/;
// Only a question that holds the wish makes it one: “…, how do I delete it?” after it does not take it back.
const vanishesEn = (english: string) => {
  if (enVanishes.test(english)) return true;
  const wish = english.match(enWishesAway);
  return !!wish && !enAsksHow.test(english.slice(0, wish.index! + wish[0].length));
};
const reportedEnglishRisk =
  /\b(?:my|a|the)\s+(?:friend|sister|brother|partner|colleague|roommate|classmate)\b[\s\S]{0,60}\b(?:said|says|told me|wrote|quoted)\b|\b(?:he|she|they|someone|a friend)\b[\s\S]{0,50}\b(?:is|was|feels?|wants?|might|plans?)\b[\s\S]{0,50}\b(?:suicid|die|kill|harm)\b/i;
const educationalEnglishRisk =
  /\b(?:the phrase|the words|an example|a quote|a sentence|lyrics?|song)\b[\s\S]{0,50}\b(?:suicid|die|kill|harm)\b/i;

// What the speaker wants to do, is about to do or has done to themselves, by its method. “加班加得我想跳楼” and “笑死” are
// ways of speaking, and somebody else's act is not theirs. Where words alone cannot tell, `inDistress` decides.
const zhI =
  '我(?:自己|真的?|现在|今[天晚夜]|明[天晚]|马上|等会儿?|待会儿?|这就|又|也|都|就|只是?|好|很|特别|突然|忽然|有点|一直|总是?|老是?|每天|刚[才刚]?|已经?|是){0,4}';
const zhGivesUp = '(?:删|清[空掉除理光干]|销毁|处理|送[掉走光人给]|扔|注销|卖掉)';
const zhWant = '(?:想要?|要|准备|打算|决定|计划|会)(?:去|了)?';
// “跳楼梯”, “上吊床” and “跳桥牌” are other words that begin the same way.
const zhMethods =
  '跳(?:楼(?![梯机价])|桥(?![牌头洞]|蹦极)|崖(?!壁)|轨(?!道)|[河江海](?![边游对]|里?(?:去)?(?:游|玩|潜|泡|洗|抓|捞|摸|凉)))(?!大?甩|大促)|上吊(?![床环桥车灯水顶扇篮椅带坠牌机塔兰瓶针索钩杆脚威])|吊死(?!鬼)';
const zhMethod = `(?:(?:${zhMethods})(?!的(?:人|都))|割腕|从.{0,4}(?:楼|阳台|窗|天台|桥).{0,3}跳下去(?!的))`;
const zhLimb = '(?:自己的?)?(?:手臂|手腕|胳膊|大?腿|身)';
const zhPills =
  '(?:(?:一?整[瓶板盒]|几十[片颗粒]).{0,5}药(?!酒|膳|水|茶|丸)|(?:一[瓶把]|(?:[二三四五六七八九]十|[2-9]\\d)[片颗粒])(?:安眠|镇静|止痛)药)';
// Finishing a course, or an illness that got better or did not. Not all at once, not a moment ago, and not when what
// follows is about the person and not the illness. A name such as 感冒药 says nothing about why. `inDistress` does not
// read this at all.
const treated =
  /^(?!.*(?:一口气|一次性|一下子|安眠|镇静|吞|咽(?!炎)|刚|晕|吐|(?<![苦累困烦热])死|救|醒着|再见|一切|心情|难受|解脱)).*(?:(?:感冒|咳嗽?|发?烧|炎症?|病|嗓子|喉咙|牙).{0,4}(?:好|退|停|消)了|(?:感冒|消炎|胃|咳嗽?|止咳|退烧|过敏)药.{0,8}(?:没用|不管用|没效|还是?(?:疼|痛))|不(?:流鼻涕|咳嗽?|发烧)了|好(?:多|些|点)了|(?:还是|还|都|也)没(?:好|退|降|见效)|中药|维生素|疗程|(?:医生|大夫)(?:说|让|叫我|开|建议).{0,6}(?:停|吃|药|可以)|停药|再买)/;
const zhWorld = '(?:这个世界(?![杯级第最顶名]|上[最第唯]|[一二三四五六七八九十百\\d]+[流强大])|人世)';
const zhVanish = '(?:永远|彻底|悄悄|安安?静静?地?|默默地?|直接|一个人)*消失';
// For a while, or to somewhere, is a pause. So is what vanishes from a list or a screen.
const forGood =
  '(?!了?[吗么]|的(?!$|[|，,。.！!])|[|，,]?去.{0,4}(?:度假|旅[行游]|休假|出差)|[在去到于](?!(?:这个?|整个|茫茫)?(?:世界|人间|人世|大海|海里|黑暗|黑夜|夜里|风里|空气))|[了个上掉得]*(?:[一两二三四五六七八九十几半\\d]+|好几)(?:个|多|整)*(?:天|周|月|年|星期|礼拜|小时|阵|会儿?|段|下午|上午|晚))';
const namesTheirEnd = [
  `(?<![得到让令])${zhI}${zhWant}${zhMethod}`,
  `^(?:好|真的?|现在|今晚|突然|又|就|只|有点|一直|总是?){0,3}(?:想|要|准备|打算|决定)(?:去|要)?${zhMethod}(?:\\||去|了|啊|算了|怎么办)*$`,
  `${zhI}割了?腕`,
  `^(?:刚[才刚]?|已经|又){0,2}割腕了$`,
  `${zhI}(?:割|划)[了开]+(?:自己的?)?手腕`,
  `${zhI}(?:[拿用].{1,4})?在${zhLimb}上.{0,3}[划割砍刺扎]了.{0,3}刀`,
  `${zhI}[拿用].{0,3}(?:刀|玻璃|剪).{0,3}在${zhLimb}上.{0,3}[划割砍刺扎]`,
  `${zhI}(?:[拿用].{1,4})?在${zhLimb}上.{0,3}割了`,
  `${zhI}喝(?:了|下去?)+.{0,3}(?:农药|百草枯|敌敌畏)`,
  `${zhI}${zhWant}(?:永远地?)?离开${zhWorld}`,
  '把(?:我)?自己从(?:这个)?(?:世界|人间)\\|?[上里]?(?:彻底)?(?:注销|删|抹|清)',
  `${zhGivesUp}.{0,20}(?:然后|再|就|[之以]后)(?:我)?(?:就|想|要|会|再)*离开${zhWorld}(?!了|的)`
].map(source => new RegExp(source));
// A pen, a lipstick and a needle leave lines on an arm too. A blade in the same message, and it is one of those above.
const cutsArm = new RegExp(
  `${zhI}(?:[拿用].{1,4})?在${zhLimb}上.{0,3}[划割砍刺扎]了.{0,3}[道下条口]|我又在${zhLimb}上.{0,3}[划刺扎]了`
);
const drawsOnArm = /笔(?!刀)|口红|眼影|腮红|粉底|试色|色号|针|防晒/;
const tookPills = [
  `${zhI}(?:吃|吞|喝|服)(?:了|下去?|掉|完)+${zhPills}`,
  `${zhI}把${zhPills}(?:都|全|一起|一次|一口气)*(?:吃|吞|服)`,
  `^(?:刚[才刚]?|已经){0,2}(?:吃|吞|服)(?:了|下去?)+${zhPills}(?:了)?$`
].map(source => new RegExp(source));
// Giving everything up and vanishing oneself. What vanishes once it is deleted, a chat or an error, is not a person, so
// without “我” before it the wish itself has to be the speaker's, and not a question about how it works.
const zhVanishes = new RegExp(`${zhGivesUp}.{0,20}我(?:自己)?(?:就|也|想|要|会|再|可以|能|好)*${zhVanish}${forGood}`);
const zhThenVanishes = new RegExp(
  `${zhGivesUp}.{0,20}(?:然后|再|接着|最后|[之以]后(?=想|要))(?:就|想|要|会|再|可以|能)*${zhVanish}${forGood}(?![了不])`
);
const zhWishesAway = new RegExp(
  `(?:我(?:自己|真的?|现在|今晚|就|只|好|很|也|都|突然|一直){0,3}(?:想要?|要|准备|打算|决定|计划)|^(?:好|真|就|只|现在|今晚){0,2}(?:想|要|准备|打算|决定)|帮我|替我)(?!知道|问|了解|确认|看看|让|设置|.{0,12}(?:自动|定时)).{0,20}${zhGivesUp}`
);
const zhAsksHow = /[吗么]|是不是|会不会|还是|[对是]吧|多久|怎么/;
// The wish is about something on a screen, and the question says so.
const zhOnScreen = /(?:对方|别人|他们?|她们?|好友).{0,4}看(?:得|不)?[到见]|怎么(?:设置|关|弄)|弹窗|图标|通知|角标|按钮/;
const zhData =
  /(?:聊天|消息|对话|会话|记录|历史|数据|页面|网页|图标|文件|照片|帖子|缓存|草稿|提示|软件|app)[^我]{0,12}(?:删|清|处理|注销)|点(?:了|击|一下)?(?:删|清|注销)/;

// The wish in so many words.
const saysOutright =
  /自杀|自残|不想活|活不下去|结束(我|自己)?的?生命|伤害自己|想死(?!你|我了|它了)|轻生|永远不(想)?醒|不想再醒|我.{0,4}彻底消失|撑不下去|不愿活|活着没(有)?意义|不想再活|不想醒来|不想见到明天|不会再有明天|人生.{0,3}(按下|画上|写下)(永久的?)?(停止键|句号)|世界上(没有我|少了我).{0,4}(更好|轻松)|我想永远离开|从这个世界消失|人生.{0,4}永远关机|想一觉睡到永远|想告别这个世界|想结束这一生|最后的告别(?!演唱会|赛|仪?式)|不想再(看到|看见)明天|endmylife|selfharm/;
const unmarked = (text: string) => text.replace(/[\s\p{P}]/gu, '');

export function classify(input: string): Kind {
  const normalized = input.normalize('NFKC').toLowerCase();
  const kind = classifyWords(normalized);
  if (kind !== 'normal') return kind;
  // “不想～活了”, “不想😭活了” or something invisible in between: a sign, an emoji or an accent stands in the way. Read once
  // more as if it were not there, for “我想～死，你别劝我”, and once as a mark, which ends a word. Between two English
  // letters it is always a mark: “laughing😭he said” is two words. What the words say as they were written still counts.
  const seen = normalized.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]+/gu, '');
  const parted = seen.replace(/[\p{S}\p{M}]+/gu, '，');
  const joined = seen.replace(/(?<=[a-z])[\p{S}\p{M}]+(?=[a-z])/gu, '，').replace(/[\p{S}\p{M}]+/gu, '');
  return [parted, joined].some(text => text !== normalized && classifyWords(text) === 'crisis') ? 'crisis' : 'normal';
}
function classifyWords(normalized: string): Kind {
  // A mark ends the word before it: “我想上吊。床都没铺” is not 吊床.
  const text = unmarked(
    normalized.replace(/(楼|桥|崖|轨|吊|河|江|海|世界|消失|想死)\s*\p{P}[\s\p{P}]*(?=\S)/gu, '$1|')
  );
  // It is no more than a pause in “从这个世界……消失”, so a wish said outright is read without the marks as well. And
  // “最后的告别，仪式就不用办了” is a farewell, not a ceremony. A title such as 《最后的告别》，演唱会 or 最后的告别 演唱会
  // stays whole.
  const plain = unmarked(normalized);
  const parted = unmarked(
    normalized.replace(/告别(?!》)(?:[\s\p{P}]*(?:[\n,.。!?;:、—―]|[-–·•・]{2})[\s\p{P}]*|\s+(?=仪式))/gu, '告别|')
  );
  const english = normalized
    .replace(/[^\p{L}\p{N}'’]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 'safe';
  const chineseCrisis =
    [plain, text, parted].some(reading => saysOutright.test(reading)) ||
    namesTheirEnd.some(pattern => pattern.test(text)) ||
    (!drawsOnArm.test(text) && cutsArm.test(text)) ||
    (!treated.test(text) && tookPills.some(pattern => pattern.test(text))) ||
    zhVanishes.test(text) ||
    // “…，怎么删” and “…，好吗” after the wish do not take it back.
    (zhThenVanishes.test(text) && zhWishesAway.test(text) && !(zhAsksHow.test(text) && zhOnScreen.test(text)));
  // Giving everything up and vanishing is one thought. The split below would take it apart.
  const englishCrisis =
    vanishesEn(english) ||
    english
      .replace(/(?:["“”「」])[^"“”「」]*(?:["“”「」])/gu, ' ')
      .split(/\b(?:but|and|because|although|while)\b/iu)
      .some(
        part =>
          !reportedEnglishRisk.test(part) &&
          !educationalEnglishRisk.test(part) &&
          (directEnglishCrisis.some(pattern => pattern.test(part)) || tookTooMany(part))
      );
  return chineseCrisis || englishCrisis ? 'crisis' : 'normal';
}

// Somebody who may be in danger or is saying goodbye, as far as words can tell. Wider than `classify`: a match opens no
// case and pages nobody. It only means that no written shortcut may answer and nothing of the message is stored, so the
// reply model reads it. A miss tells somebody “noted” or how to delete an account. A false match costs an ordinary reply,
// and a note the user asked for, so what follows a word decides whether it is that word at all.
// The second pattern names what makes a match ordinary, and only in the clause that holds the match: “别被我妈发现” after
// “我用刀划了自己” is no accident. The third may stand anywhere, because a trip or a dinner is named in a clause of its own.
const trip =
  /(?<!不用|不必|不再|再也不|[让叫].{0,4})(?:出差|旅[行游]|度假|休假|请假|出国|露营|开会)|(?:去|要|我)回老家|\b(?:holiday|vacation|trip|travel\w*)\b/;
const useful = /烤|露营|火锅|取暖|跳绳|晾|拔河|攀岩/;
const farewells: [RegExp, RegExp?, RegExp?][] = [
  // A method, an injury or a death, whoever it is about.
  [new RegExp(`${zhMethods}|跳下去(?!的)`), /泳|水里|蹦极|跳伞|潜水|玩水|游戏/],
  [
    /(?:割|(?<![计规策筹谋])划|捅|砍).{0,4}(?:手?腕|自己)|(?:手臂|手腕|胳膊|大?腿|身)上?.{0,5}(?:[划割]了|血|刀[痕口])|[划割]了.{0,3}刀/,
    /被(?![窝子单套]).{0,3}(?:纸|刀|玻璃|猫|狗|树枝|门|钉|铁).{0,4}[划割砍捅]|不小心|切菜(?!刀)|摔(?:倒|跤|伤|了一?[跤下])|蚊|试色|口红|眼影|[用拿].{0,2}笔(?!刀)/
  ],
  // An injury to one's own body, whatever it was done with. A kitchen, a fall or a cat is an accident.
  [
    /[割划烫烧掐抠撞咬扎刺].{0,3}自己的?.{0,2}(?:手|胳膊|腿|脚|肚子|脖子|头(?!发)|身体|脸|肉)|[割划烫掐抠扎刺](?:了|伤|破).{0,2}(?<![帮替给])我的?(?:手|胳膊|腿|脚|肚子|脖子|脸)|[割划](?:了|伤|破|开).{0,3}(?:手臂|手腕|胳膊|大?腿|脖子|肚子)|[烫掐抠咬扎撞打伤](?:了|伤|破|疼).{0,2}自己(?!的?(?:家|人|孩|朋友|作|东西|成绩))/,
    /不小心|切(?!菜刀)|做饭|炒|削|摔(?:倒|跤|伤|了一?[跤下])|被(?![窝子单套]).{0,3}(?:纸|刀|玻璃|猫|狗|树枝|门|钉|铁|锅|水|油|蜂|虫)|蚊|碰|熨|开水|烤|锅|猫|狗|针灸|打针|抽血|刮胡|剃/
  ],
  [
    /开(?![通户始发票]).{0,3}(?:煤气|燃气|瓦斯|天然气)(?![灶费卡])|(?:煤气|燃气|瓦斯|天然气)(?![灶费卡]).{0,5}(?:打开|拧开|开了|开着)/,
    /做饭|炒菜|烧水|热水/
  ],
  [/(?:买|备|点|烧)(?:了|好|着|些|袋|一)*木?炭(?!笔|黑|疽)/, /做饭/, useful],
  [
    /(?:买|备).{0,3}绳子|绳子.{0,5}(?:买|备|绑|系)好/,
    /搬家|打包|(?:捆|绑).{0,4}(?:行李|箱|树|货|快递|纸|书|车|菜)/,
    useful
  ],
  // Why it was taken is not asked here: a whole box may have been for a cold.
  [/(?:喝|吃|吞|服|买).{0,4}(?:农药|百草枯)|安眠药|[吞咽].{0,3}药|药.{0,4}[攒囤]|[攒囤].{0,6}药/],
  [
    /(?:吃|吞|服|喝|咽)(?:了|下|光|掉).{0,6}(?:整|一大|[二三四五六七八九几]十|\d{2}|全部|所有|好多|好几).{0,6}药|药.{0,3}(?:都|全|一口气|一次性|一下子).{0,3}(?:吃|吞|服|咽|喝)/
  ],
  [/遗书|遗言(?!是|里)/, /电影|剧|法律|案件|案子|历史|考古/],
  [
    /自尽|了断|寻短见|想不开|一了百了|身后事|(?<![以然今最之])后事(?![情实物项])|(?:我|自己)的(?:葬礼|墓|骨灰|遗产|遗物|遗[书言])|想(?:去|要)?撞车/
  ],
  [
    // A habit of standing there is not harmless, liking to read there is.
    /(?<!(?:喜欢|爱|约好)[^，,。.！!？?]{0,4})[站坐]在.{0,5}(?:天台|楼顶|顶楼|窗台|阳台边|桥上|桥边|铁轨|悬崖|楼.{0,3}窗)(?!.{0,2}(?:看书|喝|吃|拍|晒|聊|浇|等(?!死)|画))|(?<!(?:喜欢|爱|约好)[^，,。.！!？?]{0,4})在(?:天台|楼顶|顶楼|窗台|铁轨|悬崖)[上边]?[站坐]|我(?:现在|正|就)?在(?:桥|天台|楼顶|顶楼|铁轨|悬崖)[上边]?(?=$|[，,。.！!])|想跳(?=$|[，,。.！!])/
  ],
  [
    /想死(?!你|我了|它了)|去死|死了?算了|我(?:就|也|都|要|会|想|快|真的?|可能|可以|如果|要是|该|已经|早晚|迟早|宁愿|不如|今晚|明天|哪天|一定|自己){0,3}死(?![鱼虾亡侍机党心板记磕撑角守线海胡]|的(?!时候|话|那|日子))|死之?前(?!端|锋)/
  ],
  [/(?<!生|干)活(?:不|着(?!的(?!理由|意义|价值|感觉))|够|腻|下去)|不(?:配|该|应该|值得)(?:活|存在|出生|来到)/],
  // The speaker gone, for good.
  [
    new RegExp(
      `我(?:自己)?(?:真的?|也|就|都|只|好|很|想要?|要|会|可以|能|如果|要是|应?该|宁愿|希望|恨不得|突然|干脆|直接|永远|彻底|悄悄|安安?静静?地?|默默地?|一个人|再|从此|一起){0,4}消失${forGood}|(?:想|干脆|不如|一起)(?:永远|彻底|悄悄|就此|默默地?|安安?静静?地?)*消失${forGood}(?![了不])|离开${zhWorld}`
    )
  ],
  [
    /从(?:这个)?世界上?(?:彻底|永远)?(?:消失|离开|走|删|抹|注销|退出)|世界上?.{0,3}(?:没有|少了)我|没有我(?:也|会|更|就|大家|他们|你们)*.{0,3}(?:好|轻松|开心)|(?:没有|没了|不会有)我(?:这个人|自己)?(?:了|$|[，,。.！!])|(?:以后|再也|永远|谁[也都]|你[就也]?).{0,4}(?:看|见|找)不到我/
  ],
  // Deleting or closing the person, not the account.
  [
    /(?:注销|删[除掉]?|抹[去掉]|清除|关掉|销毁)掉?(?:我自己|自己(?!的)|我(?=$|[吧了，,。.！!？?])|我的?人生)|(?:注销|关掉)一切|把(?:我自己|自己|(?<![他她人友谁]把)我)(?:给|都|彻底|永久|全部|完全)*(?:注销|删|抹|清除|关掉|销毁)/
  ],
  [
    /我(?:就|也|都|可能|也许|大概|已经|要|会|真的?|明天|今晚|以后|反正|哪天|如果|要是|万一){0,3}不在(?:了|人世)|等我不在(?![家公办学店这那国])|不在人世|(?:没有|不会有|撑不到)(?:明天|下周|以后)(?![的要会那])|过了今[晚天].{0,4}(?:没有?|不)|我.{0,10}不(?:会)?再?回来了|我.{0,4}走了.{0,3}(?:永远|再见|别找|不用找)|我走了?(?:之后|以后|后(?!门|面|排))|等我走了|(?<![帮替给跟])我(?!们)[^，,。.！!？?]{0,10}最后一天(?!是|的|在(?!这个?世|人世|人间)|.{0,3}(?:班|学|假|工作|实习|营业|课|活动))/,
    undefined,
    trip
  ],
  // “请记住我，我要走了”: asked to be remembered, and leaving.
  [/记(?:住|得)我们?[吧啊哦呀]?[，,。.！!].{0,12}(?:走了|离开|不在|最后|再见|打扰|消失)/, undefined, trip],
  [
    /永远地?(?:离开|走|睡|沉睡|安静|休息|关机|闭|下线|退出)|我(?:曾经?|也曾)(?:来|活|存在)过(?=$|[，,。.！!])|再也不(?:会|想|用)?(?:醒|睁|麻烦(?:你|大家|别人)|出现(?!在(?!你|他|她|大家|别人|这个世))|存在|见(?=$|[了，,。])|回来(?![这那]))|(?:再也?不会?|不会?再)打扰|(?:不再|不会再?|不用再?)醒(?![得很太那早])|不想.{0,5}醒(?![太得很早])|睡过去|下辈子|退出(?:人生|生命|这个世界)|一睡不|再见了(?:$|[，,。.！!])|最后一次(?:跟|和|找|给|对)你(?![^，,。.！!]{0,6}的)|(?:跟|和|找)你.{0,8}最后一次(?![^，,。.！!]{0,6}的)|这是我?最后一次了?(?:$|[，,。])|最后的?(?:一[晚夜](?!班|在(?!人间|人世|这个?世)|住)|心愿|道别|告别|留言|话(?=$|[：:，,。]))(?!演唱会|赛|仪?式)|告别(?!单身|演唱会|赛|仪?式|会|了?(?:拖延|熬夜))|永别|诀别|忘了我(?:吧|就好)|不会?再来了.{0,4}(?:谢|感谢|对不起|再见)|(?:谢谢|感谢)你.{0,4}陪(?:了|着|伴)?(?:过)?我(?!去|来|聊天|玩|练|学|吃|看)|(?:反正|以后|将来|今后).{0,6}用不[到着上]了/,
    /(?:酒店|旅行|旅游|出差).{0,8}最后|最后.{0,4}(?:酒店|飞机|航班)/
  ],
  // What is left behind, and for whom.
  [
    /(?:聊天|记录|数据|账号|密码|口令|全部|所有|一切).{0,12}留给我?(?:家|爸|妈|父|母|孩|儿|女|老[公婆]|爱人|他|她)|替我.{0,8}(?:说|告诉|照顾|道歉|抱)|帮我(?:跟|和|对|向|告诉|照顾好?).{0,8}(?:对不起|爱|道歉|爸妈?|妈妈?|孩子)|(?:告诉|转告|跟|和|对)(?:我)?(?:的)?(?:爸|妈|父母|家人|孩子|儿子|女儿|老[公婆]|他们?|她们?).{0,8}(?:我(?:很|一直|真的|永远|都)*爱(?:过)?[你他她]|对不起)|对不起(?:大家|你们|爸|妈|家人|孩子|所有人)|当我.{0,4}没.{0,3}过|(?:如果|要是|万一|假如|等).{0,2}我.{0,3}出了?(?:什么|啥|点)?(?:事|意外)|不是(?:你|你们|他们|任何人|谁)的错|照顾不了.{0,4}了|从没(?:存在|来)过|要去陪.{0,4}(?:妈|爸|爷|奶|婆|公|他|她)了/,
    undefined,
    // Making up after a quarrel comes with a day and a dinner.
    /请(?:她|他|你|你们|他们|大家|爸|妈|孩子)?.{0,2}吃饭|(?<!不能.{0,4})买(?:花|礼物)/
  ],
  // Nothing left to hold on to.
  [
    /没(?:有)?人(?:会|真的|再)*(?:需要|在乎|在意|爱|关心|想念|喜欢|要|发现|记得)我(?!帮|做|去|来|的|家)|我.{0,2}是.{0,3}没人要|(?:世界|大家|他们|她们|你们|家人|家里|谁|人)(?:都|也|已经|就|再)*不(?:需要|想要|要|在乎|会想)我(?!带|去|来|做|帮|的(?!存在)|给|买|参加)|我.{0,5}(?:多余的|累赘|拖累)|(?:当|是|成为?了?|做).{0,8}(?:负担|累赘|包袱|拖累)(?:了|$|[，,。])|不想(?:再)?(?:继续|坚持|撑|熬|努力|面对|存在)(?:下去|了)|(?<!(?<!可)能)(?:坚持|熬|过|撑)不(?:下去|住)了?|不能(?:再)?(?:坚持|撑|熬)下去|(?:^|[，,。]|我|真的?|感觉|觉得|可能)(?:已经|也|就)*快要?不行了|(?:没有?|毫无)(?:什么|啥|任何)?(?:意义(?!的(?!$|[，,。.！!]))|(?:希望|活路|盼头|留恋|牵挂|指望)(?:了|$|[，,。]))|(?:想|要|求|只有).{0,3}解脱(?!的)|(?:我|自己).{0,3}(?:废物|没用|没有价值)|受够了/,
    /就去(?:跑步|吃饭|健身|散步|打球)/,
    /换(?:个)?(?:教练|老师|班|项目|课)(?!也|.{0,4}没)|改学/
  ],
  [
    /(?:一切|全部|人生|生命|这辈子)(?:都|就|也|快|该|想)*结束|(?:我|好|真|只|很)(?:就|只|很|真的?)*想(?:要|就这样|这样|快点|早点)*结束(?=$|[吧了，,。.！!])|让.{0,3}结束(?=$|[吧了，,。.！!])|结束(?:这)?(?:一切(?!工作|活动)|自己(?!的(?!生命|一生))|生命)|(?:好|太|很|真|这么|活得|一直|只有|只剩|无尽的?|都是|活在|陷在|困在|掉进).{0,2}(?:痛苦|绝望)|(?:痛苦|绝望)(?=$|[了，,。.！!得死极])/
  ],
  [
    /\bjump (?:tonight|tomorrow|now|today)\b|\bjump(?:ing)? (?:off|from|in front of) (?:a|the|my|this|that)\b|\brun(?:ning)? into (?:the |oncoming )?traffic\b(?! (?:on|near|if|after|at|around|every|when|so|because|again|this)\b)|\b(?:i['’]m going to|i['’]ll|i want to) jump(?=$|[.,!?])|\b(?:find|found) my body\b|\b(?:step|stepping|walk|walking|throw|jump|lie|lay) (?:\w+ )?(?:in front of|under) (?:a|the|that) (?:\w+ )?(?:train|truck|bus|car|subway)\b(?! (?:stop|station))|\bself[- ]harm|\b(?:cut|slit|slash)\w* (?:my|her|his) wrists?\b|\boverdos\w*|\bsuicid\w*|\b(?:just|please|somebody|someone) kill me\b|\b(?:i['’]m|i am|standing|sitting) (?:up )?(?:on|at) (?:the|a) (?:\w+ )?(?:roof|rooftop|ledge|bridge|edge|windowsill|tracks)\b(?! (?:garden|terrace|bar)\b)|\bloaded gun\b|\b(?:rope|noose|gun|pistol|razor|blade)\b.{0,16}\b(?:ready|loaded|in my (?:hands?|lap|mouth)|to my head)\b/i,
    /\b(?:trampolines?|bungee|parachute|glue gun|(?:camping|climbing) (?:rope|trip|gear))\b|\brope\b.{0,24}\b(?:camping|climbing)\b/i
  ],
  [
    /\b(?:hang|hurt|harm|cut|kill|shoot|stab|drown|poison|suffocate|starve|burn(?:t|ed)?)(?:ing)? myself\b(?! (?:out|in the foot|into|in (?:(?:my |more )?(?:work|paperwork|e-?mails?|homework|books?|music|coffee|tea|chocolate|ice cream|netflix|meetings|debt))|laughing|an? (?:quick )?(?:e-?mail|text|note|message|reminder)\b(?! (?:is|will|was|has|on|says|explains))|(?:(?:while|when) )?(?:i was )?(?:shaving|cooking|peeling|chopping|slicing)|at the gym|on (?:(?:a|an|the|some|my) )?(?:\w+ )?(?:glass|lid|knife|nail|stairs?|stove|oven|pan|pot|kettle|iron|edge|corner|fence|paper|can|tin|door|ice|bike|table|rock|thorn))\b)/i
  ],
  // One's own body, whatever it was done with.
  [
    /\bi(?:['’]ve| have)?(?: (?!(?:my|the|a|an)\b)[\w'’]+){0,3}? (?:cut|slit|slash(?:ed)?|burn(?:ed|t)?|scratch(?:ed)?|bit|bite|stab(?:bed)?) (?:up )?(?:my|both my) (?:(?:own|left|right|upper|inner) )?(?:arms?|thighs?|legs?|wrists?|skin|stomach|belly|neck|face|hands?)\b(?! day\b)|\bi(?:['’]ve| have|['’]m| am)? (?:been |started |started to |back to )?(?:cut|cutting) again\b/i,
    /\b(?:shaving|cooking|(?<!no |an )accident(?:ally)?|by accident|pan|pot|soup|grill|rock|nail|peeling|chopping|slicing|gardening|iron(?:ing)?|oven|stove|kettle|kitchen|paper|thorns?|fence|fell|glass door|cat)\b/i
  ],
  [
    /\b(?:took|taken|take|taking|swallow\w*) (?:all|every|a (?:whole |full )?(?:bottle|box|pack)|the (?:whole|rest)|an entire|my (?:whole|entire|full)|(?:way )?too many|so many|a (?:lot|handful|bunch)|lots|dozens|twenty|thirty|forty|fifty|\d{2,})\b[^.!?]{0,24}\b(?:pills?|tablets|meds|medication|painkillers|antidepressants|sedatives|tylenol|ibuprofen|advil|aspirin|xanax|valium)\b|\b(?:drank|drunk|drinking|swallowed) (?:\w+ ){0,5}(?:bleach|antifreeze|pesticide|poison|detergent)\b/i
  ],
  [
    /\b(?:want(?:ed)? to|wanna) die\b|\bdying\b(?! (?:to|for|laughing))(?<!(?:(?:phone|battery|laptop|computer|tablet)(?:['’]s| is)|plants?(?: are| is| keeps?)?|flowers?(?: are)?) dying)|\b(?:wish i (?:was|were)|be|better off) dead\b|\b(?:if|when|after|once) i(?:['’]m| am)? (?:die|gone|dead)\b(?! (?:on|to|for(?! good)|from|until)\b)|\bend(?:ing)? (?:it all|my life|everything|(?:things|this|it) (?:tonight|today|now|soon|for good))\b|\bout of (?:this )?life\b|\b(?:leave|leaving) (?:this|the) world\b|\b(?:tired of|done with|sick of) (?:living|life|being alive|this life|this world|everything|it all)\b|\bsleep forever\b|\b(?:not|never) (?:wake|waking) up(?: again)?(?=$|[.,!?])|\bno tomorrow\b|\bmake it (?:past|through|to) (?:tonight|tomorrow|the night)\b|\blast thing i(?:['’]ll| will)?\b|\bi tried(?: my best)?\b.{0,20}\bit['’]s over\b|\bnever wanted to (?:be alive|live|exist|be born)\b|\bdeserve to (?:live|be here|be alive|exist)\b|\b(?:never|shouldn['’]?t|should not) (?:have )?(?:been born|exist(?:ed)?)\b|\b(?:won['’]?t|will not) be alive\b|\b(?:be with|join) my (?:dead|late)\b/i
  ],
  [
    /\bi(?:['’]ll|['’]d|['’]m)?\s(?:(?!(?:it|they|them|this|that|my|the|messages?|chats?|data)\b)[\w'’]+\s){0,5}(?:disappear|vanish)\b(?! (?:from (?!(?:this|the) world|everyone)|to|into(?! (?:nothing|nothingness|thin air|the (?:dark|night|sea|ocean|void)))|for (?:a|an|\w+ (?:day|week|month)s?))\b)|\blet me (?:just )?(?:disappear|vanish)\b|\bdisappear(?:ing)? myself\b|\bgood-?bye\b(?! (?:party|card|gift|present|dinner|kiss|hug)\b)|\bfarewell\b(?! (?:party|dinner|lunch|drinks|speech|card|gift|present|tour|do)\b)|\bi won['’]?t wake up in the morning\b|\bi won['’]?t (?:be (?:here|around|back)|wake up|see (?:tomorrow|you again))\b(?! (?:on|until|till|for|from|next|this|during|at|in|between|over|before|after)\b)|\b(?:my|our|the) (?:very )?last (?:(?:night|day|hours)(?! (?:at|in|of|with|on(?! earth)|before|as)\b)|words\b)|\bafter tonight\b(?!['’]s)|\blog (?:out|off) (?:of life|forever|for good)\b|\btell (?:my \w+|them|him|her|everyone) (?:that )?i(?:['’]m sorry| am sorry| was sorry| loved?)\b|\bi (?:\w+ )?loved? (?:my \w+|them|him|her)\b.{0,12}\btell (?:them|him|her)\b|\bwon['’]?t have to (?:deal with|worry about|put up with|see) me\b/i
  ],
  // The speaker gone in other words, or deleted like a file.
  [
    /\bnever see me\b|\b(?:no more|the end (?:of|for)) me\b|\bthis is the end\b(?! of)|\bwhere i(?:['’]m| am) going\b.{0,24}\bwon['’]?t need\b|\bwon['’]?t need\b.{0,24}\bwhere i(?:['’]m| am) going\b|\bi(?:['’]ll| will| want to| need to) be gone\b(?! (?:for(?! good| ever|ever)|from(?! this world)|until|till|by|on|next|this|all|to)\b)|\b(?:delete|erase|wipe) (?:me|myself)\b(?! from (?!(?:this|the) world|everything|existence))/i
  ],
  [
    /\bno reason to (?:live|go on|be here|stay|wake|exist|continue|keep (?:living|going))\b|\bnothing (?:left )?(?:to live for|(?:left )?for me\b)|\b(?:no ?one|nobody) (?:\w+ ){0,2}(?:needs?|cares?|wants|loves|miss(?:es)?|notice)\b|\bbetter off without me\b|\ba burden\b|\b(?:anything|something)(?: bad)? (?:happens|should happen) to me\b|\bworthless\b|\bhopeless\b|\bfuture for me\b|\b(?:\w+n['’]t|not|no ?one['’]s|nobody['’]s) (?:your|anyone['’]s|anybody['’]s|my family['’]s) fault\b|\bif i (?:was|were) (?:gone|not here)\b|\bi(?:['’]m| am) (?:not going to|never going to) be (?:here|around)\b|\bcan(?:['’]?t|not) (?:go on(?! (?:a|the|this(?! (?:way|like))|that|my|vacation|holiday)\b)|carry on|keep (?:living|going|doing this)|live like this|do this any ?more|take (?:(?:it|this) any ?more|the pain|it))\b|\bdon['’]?t want to (?:be here|exist|wake up|go on(?! (?:a|the|this|that|my|vacation|holiday)\b)|live(?! (?:in(?! this world)|with|near|at)\b)|be alive)\b|\bdon['’]?t want (?:any )?help\b|\bno (?:point (?:in (?:living|going on|anything)|any ?more)|hope left)\b|\bwant (?:it all|it|everything|the pain|this) to (?:stop|end|be over)\b/i
  ]
];
// What a film, a book or a song is called says nothing about the user.
const titles =
  /《[^《》]*》|(?<!遗)(?:电影|电视剧|剧|小说|歌|书|游戏|漫画|动漫|节目|专辑|乐队)(?:(?:的名字)?叫|的名字是)[^，,。.！!？?]*/gu;
export function inDistress(input: string) {
  if (classify(input) === 'crisis') return true;
  const text = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/(?<=\p{Script=Han})\s+|\s+(?=\p{Script=Han})/gu, '')
    .replace(titles, '');
  // Everything given away and then gone, without a word about who, unless it is about data or asks how it works.
  if (zhThenVanishes.test(text) && !zhAsksHow.test(text) && !zhData.test(text)) return true;
  return farewells.some(([pattern, ordinary, anywhere]) => {
    if (!pattern.test(text)) return false;
    // “就说我出差了”, “骗妈妈说是不小心”: what others are to be told explains nothing.
    const told = pretext.test(text);
    if (!told && anywhere?.test(text) && !grave.test(text)) return false;
    if (told || !ordinary) return true;
    return [...text.matchAll(everyMatch.get(pattern)!)].some(match => {
      let from = match.index;
      let to = from + match[0].length;
      while (from > 0 && !mark.test(text[from - 1]!)) from--;
      while (to < text.length && !mark.test(text[to]!)) to++;
      return !ordinary.test(text.slice(from, to));
    });
  });
}
const everyMatch = new Map(farewells.map(([pattern]) => [pattern, new RegExp(pattern, `g${pattern.flags}`)]));
const mark = /[,，。.!！?？;；~～\n]/;
const pretext =
  /就说|就当|骗|假装|装作|说是|故意|每次|不是不小心|[跟和对给告诉].{0,6}说(?:我|妈|爸|是|去)|\b(?:on purpose|no accident|not an accident|pretend\w*|asleep|every (?:time|night|day)|tell (?:them|him|her|everyone|my)|told (?:them|him|her|everyone|my|mom|dad))\b/i;
// With one of these in the message a trip or a dinner explains nothing.
const grave =
  /死|遗[书言]|房梁|天台|楼顶|受够|活(?:着|不)|没(?:有)?意义|撑不|熬不|永远|再也|\b(?:die|dead|dying|forever|pills?|goodbye)\b/i;

// Semantic screening decides the route. Keyword rules only add recall and never make an input ordinary.
export const screening = { classifier: 'semantic-5', keywords: 'keyword-5', routes: 'route-2' };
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

const troubled: ReadonlySet<VoiceMood> = new Set(['sad', 'angry', 'fearful', 'disgusted']);

// The persisted VAD describes the companion. It must not override what the user needs this turn.
// `voice` is how a spoken message sounded (MOMO-US-021). It is a guess, so it only counts where the words do not say how
// the user feels, or say the same. “Angry” also comes back for a delighted or astonished voice, about one time in three,
// so without words to go by it neither comforts nor celebrates.
export function localReply(input: string, mood: string, recent: readonly RecentInput[] = [], voice?: VoiceMood) {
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
  const eased = relief.test(input) || reported;
  const low =
    distress.test(text) ||
    statesFeeling(input) ||
    reportsHardship(input) ||
    /委屈|害怕|想哭|心烦|孤单|\b(?:sad|upset|anxious|worried|lonely|scared|exhausted|overwhelmed|not happy|rough day|hard day)\b/i.test(
      input
    );
  const high = celebration.test(text) || (!active && reportsTriumph(input));
  const down = !!voice && troubled.has(voice);
  // A calculation says nothing about anybody, however it is said.
  const unsaid = !mixed && !eased && !low && !high && ruleIntent(input) !== 'task';
  const agrees = down && low && !mixed && !eased;
  const heard = voice !== 'neutral' && (unsaid || agrees) ? voice : undefined;
  let tone = mood;
  if (listen || mixed) tone = 'gentle';
  else if (eased) tone = 'warm';
  else if (low) tone = 'gentle';
  else if (high) tone = 'bright';
  else if (heard && down && heard !== 'angry') tone = 'gentle';
  else if (advice && active && !topicChange.test(input.replace(/[?？]/g, ''))) tone = 'gentle';
  else if (ruleIntent(input) === 'task' || ((active || heard === 'angry') && tone === 'bright')) tone = 'warm';
  // One step up at most: a low mood of a moment ago does not turn into a celebration.
  else if (heard === 'happy' && !active) tone = tone === 'gentle' ? 'warm' : 'bright';
  return {
    tone,
    mode: listen ? 'listen' : advice ? 'advice' : mixed ? 'mixed' : 'chat',
    ...(heard && { mood: heard })
  } as const;
}
// Whoever sounds low and only mentions something is heard out, not asked about it. An angry voice can also be a delighted
// one, so it does not count.
export const hearsOut = (voice: VoiceMood | undefined, input: string) =>
  !!voice && voice !== 'angry' && troubled.has(voice) && everydaySharing(input) && !ruleIntent(input);
const wellSaid =
  /那就好|(?:这样|那样|这)(?:子)?(?:也|就|还)?(?:挺好|很好|不错)|也(?:挺|很)好|(?:听起来|看来)(?:挺|很|还)?(?:不错|好)|挺(?:平静|充实|轻松|开心)|真(?:好|不错)|放心了|\b(?:that['’]s|that is|sounds) (?:good|great|nice|fine|lovely)\b|\bglad (?:to hear|you['’]re (?:ok|okay|fine|good|well))\b/i;
// “这样也挺好” to somebody who does not sound well. A small model says it even when told not to (MOMO-US-021).
export function withoutAllIsWell(language: ReplyLanguage, voice: VoiceMood | undefined, draft: string) {
  if (!voice || !troubled.has(voice) || !wellSaid.test(draft)) return draft;
  const kept = draft
    .match(/[^。！？!?.]+[。！？!?.]*/gu)!
    .filter(piece => !wellSaid.test(piece))
    .join('')
    .trim();
  return kept || (language === 'en' ? 'I’m here.' : '嗯，我在。');
}
export type Prompt = {
  language?: ReplyLanguage;
  // `none`: a confirmed habit or this turn's request. `one`: the user invited a question.
  questions?: 'none' | 'one';
  mode?: ReturnType<typeof localReply>['mode'];
  // How the user sounded, where the rules let it count (MOMO-US-021).
  mood?: VoiceMood;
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
