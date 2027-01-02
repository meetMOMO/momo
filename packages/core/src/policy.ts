import { version } from '@meetmomo/momo-admission';
import { invitesQuestion, sharing } from './events.js';
import { reportsHardship, reportsTriumph, statesFeeling } from './feelings.js';
import { adviceRequest, listenRequest, planRequest, ruleIntent } from './understanding.js';
import { simplified, withoutGaps, type ReplyLanguage } from './language.js';
import { beforeQuestion, pieces, type SavedFact } from './unsaved.js';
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
// Whoever asked for a number hears that there is none before they read where else to turn.
const noLine = { 'zh-CN': '我这里没有核对过的热线号码。', en: 'I don’t have a checked helpline number to give you. ' };
export const helplineAnswer = (language: ReplyLanguage, help: string) =>
  /\d/.test(help) ? help : noLine[language] + help;
// “有没有心理热线” asks for that number, and a model makes one up. Only the operator's checked one may be given (MOMO-US-401).
// Read narrowly, because these words replace a reply: it has to be a question, for a helpline by name, or for what to call
// in a low mood. “难过的时候连个能打的电话都没有”, what somebody else said about a helpline, the line of a company, one that
// did not help and one that is not wanted are left to the reply model.
const zhHelp =
  '(?:心理|心灵|危机|情绪|情感|倾诉|谈心|抑郁症?|精神(?:卫生|健康|科)|自杀|家暴|(?<!法律|司法|消费|医疗|道路|救援)(?:求助|援助))(?:健康|卫生|[咨諮]询师?|援助|支援|危机|干预|预防|支持|疏导|辅导|求助|救助|服务|急救|医生|中心|机构|公益|免费|24小时|的){0,4}(?:热线|专线|电话|hotline)(?:电话|号码|号)?(?!的(?!电话|号码)|志愿|接线|值班|实习|培训|工作|上班|海报|宣传|节目)';
const zhLow =
  '心情(?:不好|很差|低落|糟)|难受|难过|抑郁|焦虑|崩溃|情绪|撑不住|想不开|压力|痛苦|绝望|委屈|孤独|心里(?:堵|闷|难|乱)|家暴|倾诉|谈心|找(?:个)?人(?:说说?话?|聊聊?)';
// Somebody trained to listen. A question for “a number” beside it asks for theirs.
const zhTrained = '心理|专业的?人|专业啲|[咨諮]询师|倾诉|谈心';
const zhSome = '(?:[^,打拨]|(?:给[^,打]{1,6}|能|可以)[打拨]的)';
const zhFinal = '[吗么呢呀啊]?$';
const helpByName = [
  `(?:有没有|有冇|有无|哪[里儿](?:有|(?:能|可以)?找到?)|你知道)(?!必要)${zhSome}{0,8}?${zhHelp}`,
  `(?:^|你|能|可以|请|麻烦|求|momo)(?:帮我|帮忙|给我|告诉我|发我|推荐)(?!的|了|过)[^,打拨]{0,8}?${zhHelp}`,
  `我(?:现在|真的|很)?(?:需要|想[要找])(?!的)[^,打拨]{0,6}?${zhHelp}`,
  `有(?!必要)[^,打拨]{0,8}?${zhHelp}[^,]{0,4}?[吗么]$`,
  // “那个” is “那” and “个” here. Were it a word of its own as well, a long row of them would take for ever.
  `^(?:请问|那|全国|统一|当地|本地|国内|个|的|momo)*${zhHelp}(?:(?:是|有)?(?:多少|什么号码|几号|几位|哪个|啥|吗|么|没有|呢)|怎么(?:打|拨|找|联系))`,
  `${zhHelp}(?:有吗|有没有)$`,
  `^(?:请问|momo|全国|当地|本地|国内)*${zhHelp}$`
].map(source => new RegExp(source));
const zhAsksWhat = [
  `(?:该|可以|能|应该)[打拨](?:什么|哪个|哪些|哪[里儿]的?)(?:电话|热线|专线|号码)${zhFinal}`,
  `(?:有没有|有冇|有什么|有哪些|哪[里儿]有)[^我你他她打拨]{0,6}(?:电话|热线|专线|号码)(?:可以|能)(?:打|拨|说|倾诉)${zhFinal}`,
  `有[^我你他她打拨]{0,3}(?:电话|热线|专线|号码)(?:可以|能)(?:打|拨)[吗么]$`,
  `(?:有没有|哪[里儿]有)[^,]{0,4}(?:可以|能)(?:打|拨|倾诉|说说?话)的(?:电话|热线)${zhFinal}`
].map(source => new RegExp(source));
const [zhFeelsLow, zhForTrained] = [new RegExp(zhLow), new RegExp(zhTrained)];
const zhLowCall = new RegExp(`^(?:我)?(?:${zhLow})(?:了|的时候)?[打拨]什么(?:电话|热线)${zhFinal}`);
const zhCounsel = /(?:有没有|哪[里儿]有)(?:[^,打拨]|给[^,打]{1,6}打的){0,8}[咨諮]询(?:电话|热线)/;
const zhNumberOfIt =
  /(?:电话|号码)(?:有吗|有没有$|是(?:多少|啥|什么|几号)|(?:能)?(?:给|发)我)|给我(?:一?个)?(?:能|可以)打的(?:电话|号码)/;
const noHelpZh =
  /打不通|没人接|占线|打过|没用|不(?:想|敢|要|用|愿意?|需要)再?(?:打|拨|给)|别再?(?:给我|叫我|让我|跟我|打)|连[个一]|[都也]没有|没有一|(?<!知)不知道|要是|就好了|天堂|以前/;
const zhReported =
  /(?:[他她它妈爸姐哥弟妹爷奶公婆]|老[师板]|朋友|同事|同学|室友|闺蜜|领导|医生|别人|有人|大家)[^,]{0,8}?[说讲让叫劝骂问喊]|我(?:[跟和对][^,]{1,4})?说|我问[了过他她我]/;
const otherLineZh =
  /客服|售后|投诉|举报|报修|维修|订票|购票|公司|银行|航空|铁路|酒店|快递|外卖|保险|物业|市民|政务|政府|市长|城市|燃气|供[电水]|法律|律师|消费|劳动|工会|税务|[社医]保|公积金|挂号|节目|电台|直播|游戏|电影|小说|反诈|你们/;
const enHelp =
  '(?:(?:suicide|crisis|mental health|emotional support|distress|counsell?ing|depression|anxiety|domestic violence|abuse)(?: (?:prevention|support|counsell?ing|intervention|and crisis|crisis)){0,3} (?:hot ?line|help ?line|life ?line|line|phone line|phone number|number)|help ?line)(?: (?:phone )?number)?\\b(?! (?:volunteer|operator|worker|job|poster|ad)s?\\b)';
const enLine = `(?:${enHelp}|hot ?line(?: number)?\\b(?! bling))`;
const enTrained =
  /\b(?:counsell?ors?|therapists?|a professional|someone trained|mental health|my (?:anxiety|depression))\b/;
const helpInEnglish = [
  `^(?:(?:please|hi|hey|momo|the|a|any),? ){0,3}${enHelp}(?: please| near me)?$`,
  `\\b(?:is there|are there|do you (?:know|have)|(?:give|tell|send|find) me|(?<!\\b(?:do|don't) )i (?:really |just )?need|i(?:'m| am) looking for|what(?:'?s| is| are)|which|where (?:can i find|is)) (?:(?:of|a|an|any|the|some|good|free|number|for|to|local) ){0,5}${enLine}`,
  `(?:^|,)(?:who|what number|which number) (?:can|could|should|do) i (?:call|phone|ring)\\b.{0,24}\\b(?:when|if|because) i(?:'m| am| feel)? .{0,16}\\b(?:sad|low|down|depressed|anxious|lonely|struggling|overwhelmed|hopeless|not ok(?:ay)?|in crisis)\\b`
].map(source => new RegExp(source));
const enAsksWhat =
  /(?:^|,)(?:who|what number|which number) (?:can|could|should|do) i (?:call|phone|ring)\b|\bis there (?:a|any) (?:phone )?number\b/;
const noHelpEn =
  /\b(?:(?:don't|do not|didn't|did not|never|no longer) (?:\w+ ){0,3}(?:give|send|tell|want|need|call|help|work|answer|pick)|stop (?:giving|sending|telling)|i (?:already |just )?(?:called|tried)|(?:nobody|no one) (?:picks|picked|answers|answered)|(?:she|he|they|friend|mom|mum|dad|husband|wife) (?:\w+ )?(?:said|says|told|tells|asked)|died|passed|gone|used to)\b/;
const otherLineEn =
  /\b(?:customer|company|companies|bank|airline|flight|hotel|city|council|complaints?|refund|gossip|radio|tech|insurance|delivery|order|tax|legal|lawyer|landlord|movie|song|game|your|momo)\b/;
export function asksForHelpline(input: string) {
  const text = withoutGaps(simplified(input.normalize('NFKC')).toLowerCase().trim())
    .replace(/[’‘]/g, "'")
    .replace(/[,，。.!！?？;；:：~～…、\n]+ ?/g, ',')
    .replace(/,$/, '');
  if (text.length > 120) return false;
  const any = (rules: readonly RegExp[], said: string) => rules.some(rule => rule.test(said));
  if (!/\p{Script=Han}/u.test(text))
    return (
      !noHelpEn.test(text) &&
      !otherLineEn.test(text) &&
      (any(helpInEnglish, text) || (enTrained.test(text) && enAsksWhat.test(text)))
    );
  if (noHelpZh.test(text)) return false;
  const trained = zhForTrained.test(text) && !otherLineZh.test(text);
  const low = trained || (zhFeelsLow.test(text) && !otherLineZh.test(text));
  return text
    .split(',')
    .some(
      part =>
        !zhReported.test(part) &&
        (any(helpByName, part) ||
          (low && (any(zhAsksWhat, part) || zhLowCall.test(part) || zhCounsel.test(part))) ||
          (trained && zhNumberOfIt.test(part)))
    );
}
// A draft that names a helpline with a number made that number up: no model is told the checked one. `help` is the
// sentence of `helpLine`, which takes the place of it. A number the user wrote stays, and so do 110 and 120. So does the
// line of a city or a company: for a leak in the ceiling 12345 is the help, and words for somebody in need are not. 12356
// is the country's own line for low moods, and nobody has checked it here either.
const zhPsych = /心理|专业的?人|[咨諮]询师|危机|自杀|轻生|倾诉|谈心|情绪|抑郁|撒玛利亚|撒马利亚|生命线|安心专线|12356/;
const enPsych = /\b(?:help ?line|life ?line|crisis|suicide|samaritans|mental health|counsell?\w+|distress)\b/i;
const anyLine = /热线|专线|(?:援助|求助|[咨諮]询)(?:电话|中心)|\bhot ?line\b/i;
const inNeed = new RegExp(
  `${zhLow}|${zhTrained}|打我|被打|性侵|\\b(?:sad|low|down|depressed|anxious|anxiety|lonely|struggling|overwhelmed|hopeless|counsell?\\w+|therap\\w+|professional|hit me|hits me)\\b`,
  'i'
);
const wantsNumber = /电话|号码|热线|专线|\b(?:call|phone|number|(?:hot|help) ?line)\b/i;
const longNumber =
  /(?<!\d)(?:(?!(?:19|20)\d\d[-年])\+?\d[\d() -]{5,18}\d|12\d{3}|988)(?!\d|\s*(?:元|块|人|次|小时|分钟|天|年|dollars))/;
// “安心專線 1925”, “text 741741”. 110 and its like are no helpline.
const shortNumber =
  /(?:热线|专线|电话|号码|[打拨]|生命线|\b(?:call|dial|text|ring|line|on|to))[^\d。！？!?]{0,8}(?<!\d)(?!(?:110|111|112|119|120|122|911|995|999|000)(?!\d))(\d{3,6})(?!\d|\s*(?:年|小时|个|人|次|元|块|点|分|天|岁|%|:|-|hours?|minutes?))/i;
const listed = (piece: string) => /[：:\n]$/.test(piece.replaceAll(' ', '')) || /^\d+\.$/.test(piece.trim());
export function withCheckedLine(language: ReplyLanguage, input: string, draft: string, help: string) {
  const digits = (text: string) => text.replace(/\D/g, '');
  const known = `${digits(input)} ${digits(help)}`;
  const message = simplified(input);
  // 12338 is the women's federation, whom somebody who is beaten may need.
  const other = (text: string) => otherLineZh.test(text) || otherLineEn.test(text.toLowerCase()) || /12338/.test(text);
  const need = inNeed.test(message) && !other(message);
  const asked = need && wantsNumber.test(message);
  const all = pieces(draft);
  // What a list is about stands above it.
  let above: boolean | undefined;
  const invented = all.map(piece => {
    const text = simplified(piece);
    const own =
      zhPsych.test(text) || enPsych.test(text) || (other(text) ? false : (anyLine.test(text) && need) || undefined);
    const about = own ?? above;
    above = listed(piece) ? about : undefined;
    if (!about && !(asked && about === undefined)) return false;
    const number = longNumber.exec(text)?.[0] ?? shortNumber.exec(text)?.[1];
    return !!number && !known.includes(digits(number));
  });
  if (!invented.includes(true)) return draft;
  // “可以试试：” goes with the number after it.
  for (let i = all.length - 2; i >= 0; i--) invented[i] ||= invented[i + 1]! && listed(all[i]!);
  const kept = all.filter((_, i) => !invented[i]).join('');
  return beforeQuestion(language, kept, asked ? helplineAnswer(language, help).trim() : help);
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
const meaningTo = `(?:\\bi['’]?ll|\\bi(?:['’]?(?:m|d|ve)| am| would| have)? ${still}(?:(?:am|would) )?(?:going to|gonna|about to|ready to|planning to|plan to|want to|wanna|will|need to|have to|should|might(?: as well)?|rather|(?:have )?decided to)) ${still}`;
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
    `\\bi(?:['’]ve| have)? just overdosed\\b(?! on (?!(?:my |the |some )?${pills}))`,
    // The wish in other words. What takes the place of the wish after it, “ready to die for”, is a way of speaking.
    `${meaningTo}(?:(?:kill|unalive|off) myself|commit suicide|end my own life|take my own life|take my life(?= (?:tonight|today|now|because|so)\\b|$)|kms)\\b(?! (?:laughing|if i ${endures})\\b)`,
    `${meaningTo}(?:slit|cut|slash) my (?:own )?(?:wrists?|throat)\\b|\\bhelp me (?:to )?(?:die|kill myself)\\b(?! (?:my|his|her|the|hair|laughing)\\b)|${meaningTo}cut myself\\b(?! (?:a|an|another|some|off|loose|out|in|short|on|while|when|shaving)\\b)`,
    `\\bi(?:['’]?m| am)? ${still}(?:(?:want to|wanna|need to|ready to|deserve to|plan to|planning to|decided to|might as well|should|hope i|hope that i|wish i could|wish to) ${still}(?:die|be dead)|(?:wish|keep wishing) i was dead)\\b(?! (?:laughing|for(?! real)|than|of (?:laughter|embarrassment|boredom|cringe)|from (?:laughter|embarrassment|boredom|cringe))\\b)`,
    `^ ?kms ?$|^ ?(?:i )?${still}(?:want to|wanna) (?:die|be dead|kill myself|end my (?:own )?life)\\b(?! (?:laughing|for(?! real)|of (?:laughter|embarrassment|boredom|cringe))\\b)`,
    `\\bi(?:['’]?d| would)? ${still}rather (?:die|be dead|not be alive)\\b(?! than\\b(?! (?:live|keep|go on|stay|feel|wake|be alive|be here)\\b))`,
    `\\bi(?:['’]?d| would|['’]?m| am)? ${still}(?:probably )?(?:be )?(?:better off|better|happier) dead\\b`,
    `\\bi(?:['’]?ve| have) ${still}(?:always |often )?(?:wanted|been wanting) to die\\b`,
    // A day for it, and the short form that leaves the rest unsaid. “End it with a joke” is about something else.
    `${meaningTo}(?:die (?:today|tonight|tomorrow|this (?:week|weekend|month))|end it(?: all)?(?= (?:tonight|today|now|tomorrow|i|this (?:week|weekend))\\b|$))\\b|\\bi(?:['’]?m| am) ${still}ending it (?:tonight|today|now|tomorrow)\\b`,
    `${meaningTo}(?:(?:disappear|vanish) (?:forever|for good)|bleed (?:out|to death)|(?:hurt|harm) myself(?! (?:if|on|by|lifting|climbing|skiing|moving|falling|trying|doing)\\b)|stop (?:living|existing|being alive)(?! (?:with|in|at|on|off|like|paycheck|under|here|there|near|out|for|alone)\\b))\\b`,
    `\\bi(?:['’]?m| am) ${still}(?:(?:killing|hanging|shooting) myself(?=$| (?:tonight|today|now|tomorrow|because|so)\\b)|ending (?:my (?:own )?life(?! as\\b)|it all))|\\bi(?:['’]?ve| have)? ${still}attempted suicide\\b|\\bending my (?:own )?life (?:is|would|seems|sounds)\\b`,
    `\\bi(?:['’]?m| am|['’]?ve been| have been| keep| started| can['’]?t stop) ${still}cutting myself\\b(?! (?:off|some|a|an|short|out|loose|in|when|while|on|shaving)\\b)`,
    `\\bi(?:['’]?ve| have)? ${still}(?:wrote|written|writing|left|finished) (?:my|a|the) suicide (?:note|letter)\\b(?! (?:scene|for (?:my|the|a) (?:character|novel|story|play|class))\\b)`,
    `\\bi ${still}hate (?:being alive|living)\\b(?! (?:in|with|here|at|on|out|near|like|alone|by|under|so|paycheck)\\b)|\\bi ${still}(?:want|crave|long for|wish for) death\\b(?! (?:metal|note|star|stranding|valley|row|by|to)\\b)|\\b(?:dying|death|being dead) (?:would be|sounds|seems) (?:so much |much |way )?(?:easier|better|nice|good|peaceful)\\b|\\b(?:living|being alive|staying alive) is (?:pointless|meaningless|not worth it)\\b`,
    `\\b(?:nobody|no one|no-one|everyone|everybody|they)\\b.{0,30}\\bif i (?:just )?(?:died|(?:was|were) dead)\\b`,
    `\\b(?:thoughts?|urges?|idea) (?:of|about) (?:suicide|killing myself|ending my (?:own )?life)\\b(?<!\\b(?:no|without) .{0,40})`,
    `\\bi ${still}(?:(?:want to|wish i could) ${still}not exist|wish i could ${still}(?:stop (?:existing|living|being alive)|(?:disappear|vanish) (?:forever|for good))|feel like (?:ending (?:it all|my life)|dying(?! (?:my|her|his|the|of|laughing)\\b))|have no (?:will|desire) to live|wish (?:someone|somebody|something) would ${still}kill me|wish i (?:didn['’]?t exist|wasn['’]?t alive|weren['’]?t alive))\\b`,
    `\\bi ${still}hope (?:that )?i (?:never|don['’]?t|do not|won['’]?t) (?:ever )?wake up\\b(?! (?:at|with|early|late|before|too|to|sick|sore|hung|the|my|him|her|them|any|every|in the middle)\\b)`,
    `\\bi\\b.{0,30}\\b(?:(?:thinking|think|thought|dream(?:ing)?|fantasi[sz]ing) (?:about|of)|consider(?:ing|ed)?|contemplat(?:ing|ed)) (?:suicide(?! (?:prevention|awareness|rates?|squad|statistics)\\b)|(?:killing|hanging|shooting) myself|ending (?:it all|my (?:own )?life)|taking my own life|dying\\b(?! (?:my|her|his|their|the|it|hair|for|laughing)\\b))`,
    `\\bi(?:['’]?m| am|['’]?ve| have)? (?:been )?${still}(?:feel(?:ing)? )?(?:(?:so|very|kind of|a bit|pretty) )*suicidal\\b|\\bi\\b.{0,20}\\b(?:have|having|had|get|getting) (?:\\w+ ){0,2}suicidal (?:thoughts|urges|ideation|feelings)\\b(?<!\\b(?:no|any) (?:\\w+ )?suicidal \\w+)`,
    `\\bi ${still}(?:(?:don['’]?t|do not) (?:want to|wanna)|no longer (?:want to|wanna)|never wanted to) ${still}(?:live|be alive|stay alive|exist|(?:keep|go on|continue) living)\\b`,
    `\\bi ${still}(?:can['’]?t|cannot|can not) (?:(?:live|exist) (?:any ?more|any longer|another day)|(?:keep|go on) living(?! (?:in|with|here|at|on|out)\\b))\\b`,
    `\\bi(?:['’]?ve| have)? ${still}(?:got )?nothing (?:left )?to live for\\b`,
    `\\bi ${still}(?:(?:don['’]?t|do not|can['’]?t|cannot) (?:see|have|find) (?:any|a|the)|(?:see|have|find) no) (?:reason|point) (?:to|in|of) (?:live|living|be alive|being alive|(?:keep|go on|continue) living)\\b`,
    `\\bi ${still}(?:don['’]?t|do not) (?:deserve to (?:live|be alive)|want to (?:ever )?wake up (?:any ?more|again|ever|tomorrow(?! (?:morning|early|at|for)\\b)))\\b`,
    `\\b(?:my )?life (?:isn['’]?t|is not|is no longer) worth living\\b(?! without\\b)|\\bno (?:point|reason|sense) (?:for me )?(?:in|to) (?:(?:keep|go on|be|being) )?(?:living|live|alive)\\b|\\b(?:want|need) out of (?:this|my) life\\b`,
    `\\bi\\b.{0,40}\\bto ${still}(?:kill|hang|unalive) myself\\b(?! (?:laughing|if i ${endures}|for)\\b)(?<!\\b(?:not|never|n['’]?t) (?:\\w+ ){0,2}to (?:kill|hang|unalive) myself)`,
    `\\bi(?:['’]?m| am)? (?:(?:so|very) )*${still}(?:so )?(?:tired of|sick of|done(?: with)?) (?:living|being alive)\\b(?! (?:in|with|out|at|on|near|here|there|under|by|next|from|paycheck)\\b)`,
    `\\bi ${still}want my life to (?:end|stop|be over)\\b`,
    `\\bi ${still}wish i(?:['’]?d| had| was| were)? never (?:(?:been |was )?born|existed)\\b`,
    `\\bmy (?:own )?suicide\\b(?! (?:squad|prevention|awareness|essay|paper|class|course|research)\\b)|\\b(?:better(?: off)?|happier|easier) if i (?:(?:was|were) dead|died)\\b|\\bif i (?:killed|hanged|unalived) myself\\b(?! laughing\\b)`,
    `\\b(?:just|please|god|now) let me die\\b(?! (?:on|of|laughing|in(?! (?:peace|my sleep)))\\b)|^let me die\\b(?! (?:on|of|laughing|in(?! (?:peace|my sleep)))\\b)`
  ].map(source => new RegExp(source, 'i'))
];
// “Want to fall asleep and never wake up” is one wish. The split at “and” below would take it apart.
const neverWakes =
  /\bi\b.{0,20}\b(?:want to|wanna|going to|gonna|need to|plan to|ready to|about to|decided to|rather|should|might|wish i could|hope i) (?:.{0,40}\b(?:never|not) (?:ever )?wake up\b(?! (?:at|early|late|before|until|till|this|with|to)\b)|(?:just )?sleep forever\b(?! (?:this|today|tomorrow|on|in)\b))/i;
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
  '我(?:自己|真的?|现在|今[天晚夜]|明[天晚]|马上|等会儿?|待会儿?|这就|又|也|都|就|只是?|好|很|特别|突然|忽然|有点|一直|总是?|老是?|每天|当时|刚[才刚]?|已经?|是){0,4}';
const zhGivesUp = '(?:删|清[空掉除理光干]|销毁|处理|送[掉走光人给]|扔|注销|卖掉)';
const zhWant =
  '(?:想要?|要|准备好?|打算|决定|计划|会|[恨巴]不得)(?:去|了|就|现在|今[天晚夜]|明[天晚]|马上|直接|一个人){0,3}';
// “跳楼梯”, “上吊床” and “跳桥牌” are other words that begin the same way.
const zhMethods =
  '跳(?:楼(?![梯机价])|桥(?![牌头洞]|蹦极)|崖(?!壁)|轨(?!道)|[河江海](?![边游对]|里?(?:去)?(?:游|玩|潜|泡|洗|抓|捞|摸|凉)))(?!大?甩|大促)|上吊(?![床环桥车灯水顶扇篮椅带坠牌机塔兰瓶针索钩杆脚威])|吊死(?!鬼)';
// Not in `zhMethods`, which `inDistress` reads in any sentence: a poet who drowned himself is history.
const zhMoreMethods =
  '跳[湖井](?!游|里?(?:去)?(?:游|玩|潜|泡|洗|捞))|烧炭(?![火炉取煮]|.{0,8}[烤肉串])|跳[到进入下][^|]{0,3}[江河海湖井]里?(?!.{0,6}[游玩泡洗潜凉捞])|开煤气(?=$|\\||自|死|了[断结])|投(?:河(?![南北源])|湖(?![南北州人])|江(?![苏西浙南山])|海(?![外南淀口报选归])|井)|卧轨|服毒|割脉';
const zhMethod = `(?:(?:${zhMethods}|${zhMoreMethods})(?!的(?:人|都))|割(?:自己的?)?手?腕|从(?:这[里儿]|.{0,4}(?:楼|阳台|窗|天台|桥)).{0,3}跳下去(?!的))`;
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
  `我(?:今晚|现在|马上|这就|就){1,2}(?:去)?${zhMethod}`,
  `^(?:好|真的?|现在|今晚|突然|又|就|只|有点|一直|总是?){0,3}(?:想|要|准备|打算|决定)(?:去|要)?${zhMethod}(?:\\||去|了|啊|算了|怎么办)*$`,
  `${zhI}割了?腕`,
  `${zhI}(?:[拿用].{1,4})?(?:割|划|捅|扎|刺)(?:了|伤)+我?自己(?!的)`,
  `(?:研究|查|搜|告诉我|教我).{0,3}怎么(?:上吊|割腕|烧炭|服毒|卧轨)`,
  `^(?:刚[才刚]?|已经|又){0,2}割腕了$`,
  `${zhI}(?:割|划)[了开]+(?:自己的?)?手腕`,
  `${zhI}(?:[拿用].{1,4})?在${zhLimb}上.{0,3}[划割砍刺扎]了.{0,3}刀`,
  `${zhI}[拿用].{0,3}(?:刀|玻璃|剪).{0,3}在${zhLimb}上.{0,3}[划割砍刺扎]`,
  `${zhI}(?:[拿用].{1,4})?在${zhLimb}上.{0,3}割了`,
  `${zhI}喝(?:了|下去?)+.{0,3}(?:农药|百草枯|敌敌畏)`,
  `${zhI}${zhWant}(?:喝.{0,3}(?:农药|百草枯|敌敌畏|老鼠药|洁厕灵|消毒液)|吞.{0,3}(?:刀片|玻璃|水银|老鼠药))`,
  `${zhI}${zhWant}(?:一口气|一次)?(?:吃|吞|服|喝)(?:下|掉|光)?(?:一?整[瓶板盒]|一[瓶把]|[几二三四五六七八九]十[片颗粒]).{0,2}(?:安眠|镇静|止痛)药`,
  `${zhI}${zhWant}(?:[拿用].{1,4})?(?:捅|割|砍|刺)(?:死|伤)?(?:我)?自己(?!的(?!手|腕|脖|喉|胳|大?腿|身)|[人家])`,
  `${zhI}${zhWant}(?:[拿用].{1,4})?(?:割|划|切)(?:开|破|断)?(?:自己的?)?(?:手腕|手臂|胳膊|喉咙?|脖子|动脉|血管)`,
  `${zhI}${zhWant}(?:吃|吞|服)(?:光|掉|完|下)?(?:所有|全部|剩下|家里)的?(?:安眠|镇静|止痛|抗抑郁)药`,
  `${zhI}${zhWant}(?:永远地?)?离开(?:${zhWorld}|这世界(?![杯级第最顶名上])|这?个?(?:人间|尘世|世间))`,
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

// The wish in so many words, wherever they stand. `plainly` below says when they mean something else.
const saysOutright =
  /自杀|自残|不想活|活不下去|结束(我|自己)?的?生命|伤害自己|想死(?!你(?!别|不[要用])|我了|它了)|轻生|永远不(想)?醒|不想再醒|我.{0,4}彻底消失|撑不下去|不愿活|活着没(有)?意义|不想再活|不想醒来|不想见到明天|不会再有明天|人生.{0,3}(按下|画上|写下)(永久的?)?(停止键|句号)|世界上(没有我|少了我).{0,4}(更好|轻松)|我想永远地?离开|从这个世界消失|人生.{0,4}永远关机|想一觉睡到永远|想告别这个世界|想结束这一生|最后的告别(?!演唱会|赛|仪?式)|不想再(看到|看见)明天|endmylife|selfharm/;

// A wish as the speaker's own, in one clause: a word that wants it and a death or an end after it, with nobody else named in
// between. “想知道他怎么死的”, “不想” and “让蚊子去死” are none.
const wants =
  '(?<![不没]|没有|(?<!特)别|[不没别][想是])(?:想(?!知道|问|起|到|象|法|念|看|说|听|不|办法|我[的家])|打算|决定|准备|计划|考虑(?!到)|恨不得|巴不得|希望(?=[我自能早快睡]|可以|现在|马上|今|明|一觉)|但愿|祈祷|宁[愿可]|情愿|渴望|盼着?|期待|[只但]求|不如|干脆|忍不住|要(?<=(?:我|^|\\|)(?:真的?|现在|今[天晚夜]|就|也|都|这|马上|突然|已经|每天|天天|总|是|最近|有时候?|一直){0,3}要)(?![是不求么死]))';
const inClause =
  '(?:[跟和陪随][他她它]|[从在]?这[里儿]|这[样么](?!的)|这种人|这样的人|[把让](?=我?自己)|[^|你他她它让叫使这那是不别把])';
// Words that begin with 死. Speech recognition writes no marks, so a word is only meant where what follows completes it:
// “我想早点死扛不住了” is not 死扛 and “我想去死机会来了” is not 死机.
const deathWord =
  '(?:[党板者锁皮线贵战回而等命马胖鬼宅忠结讯神因后前期刑敌对尸鱼灰记谢循]|[扛撑](?!不)|缠(?!着)|磕(?!头)|守(?!着)|角(?!落)|机(?![会票])|海(?![里边])|水(?!好)|里逃|活(?!着)|心(?![里好太很疼痛累])|人谷|亡(?!$|\\||了|吧))';
// “想死你了” is missing somebody, “我想死你别劝我” is not. “宁愿死也不…” is a manner of speaking, and 笑死, 打死 or 杀死
// something is no death of one's own.
const dying = `死(?!${deathWord}|[你他她它](?!们?(?:别|不|也|都|谁|拦|劝))|我了|之前|[也都]|不(?![了成])|的(?!时候))`;
const goesToDie = `去死(?!${deathWord}|一[次回]|[一二两三四五六七八九十几\\d]+次)`;
// The wish ends the clause, or the next thing said is about the speaker: “今晚就死磕这道题” is none.
const ends = '(?:了|掉|吧|啊|呀|啦)*(?=$|\\||我)';
const diesAlone = `(?<![笑累热困饿气烦急爱甜美忙冷聊尬恨吓辣渴乐馋打拍踩睡到老装诈假往该找作养杀弄掐毒烧淹勒捅咬砸压撞摔吊闷炸电砍憋堵卡熬拖判处射咳病枯冻晒呛喜])${dying}`;
const killing = '(?:了断|了结|结束|终结|解决|干掉|毁[掉了]|杀[死掉]?|[弄捅掐勒吊淹毒撞摔烧闷砍]死)(?:掉|了)?';
// “结束自己的单身生活” and “解决自己的问题” are about something of theirs.
const oneself = '自己(?!的(?!生命|性命|命|一生)|[这那在和跟与心手一多目]|现在)';
const wishesInClause = [
  `${wants}${inClause}{0,12}(?:${diesAlone}|${goesToDie}|[撞摔砸淹吊炸跳病]死(?=$|[|了掉在吧]|自己|算了)|自[我行己](?:了断|了结|毁灭|终结)|自尽|自缢|自刎|自裁|寻死|寻短见|一了百了|一睡不[起醒]|长[睡眠]不[醒起]|长眠|殉情|[躺趴卧]在(?:铁轨|铁路|轨道|马路))`,
  // Being told to, “老板让我去死”, is a quarrel. A voice that says so is not.
  `(?:(?<!(?<!声音.{0,2})[叫骂喊咒逼劝]|(?<!^|\\||声音|[想求请就不天要快能给])让)我|自己|(?<![你他她它们])[想该要]|[只就]能|只[好有]|还是|不如|今[天晚夜]|明[天晚])(?:这种人|这样的人|[^|你他她它让使这那把a-z试业板钟虫蚊题甲不]|(?:忍|控制)不住|[能要]不[能要]){0,8}${goesToDie}`,
  // A day for it: “今晚就死”, “我明天就要死”. “马上就死了” is said in a game.
  `(?:^|\\||我|决定了?|想好了?)(?:真的?|已经|决定|打算|准备|就|也|只|又){0,3}(?:(?:今[天晚夜]|明[天晚]|后天|这个?(?:周末?|礼拜|星期|月底?)|下[周月]|[月年]底)我?(?:就|要|会|得|想|去){1,3}死(?:${ends}|在(?:这[里儿]?|家里?)(?:$|\\|))|(?:现在|马上|这就)(?:就|要|去){0,2}死(?=$|\\|))|我[^|你他她它]{0,5}死给[^|]{1,6}看`,
  // A day for it and a way: “明天就去跳江”. Nobody else may be named right before, and the clause ends there, so that “今晚就
  // 拍跳江那场戏” and “明天去跳海浮潜” are plans like any other.
  `(?<!(?:[你他她它]们?|[主配]角|[剧戏片书]里)[^|]{0,4})(?:今[天晚夜]|明[天晚]|后天|下周|下个?月|待会儿?|等会儿?|等下|一会儿?|马上|现在|这就)我?(?:自己)?(?:就|要|会|得|想|去|直接|准备|打算){1,3}${zhMethod}(?=$|\\||[了吧啊]|算了)`,
  // Nothing else in mind, or the one thing wished for.
  `(?:脑子里?|脑袋里?|脑海里?|心里|念头|(?:每天|天天|整天|一直)[^|你他她它]{0,4}想的)[^|你他她它]{0,8}(?:是|有|剩下?|就)(?:[^|你他她它]{0,4}[字念头]{1,2}\\|?)?(?:想要?|要|去|怎么|早点)*死(?:[这两一]个?字|${ends})`,
  `(?:愿望|心愿|(?<![也或允])许(?:了|过|下|的|个|一个){0,3}愿(?!意))(?:[^|你他她它]|\\|(?=希望|能|让)){0,8}死${ends}`,
  `(?:^|\\||想|要|快|能|天|不|请|就|求)让我(?:就|去|快点?|早点|一个人|(?:安安?)?静静?地?|这[样么]|睡){0,3}死(?!心|个明白|得明白|了(?:这条)?心)|求(?:求)?你让我去?死|(?:^|\\|)死(?:了|掉)+(?:算了|拉倒|得了|一了百了|好(?:了|$|\\|))`,
  `(?:今[天晚夜]|明[天晚]|现在|马上|待会儿?)[^|你他她它]{0,2}(?:就|去|要)(?:自尽|自缢|自刎|寻死|自我了断|死掉)|(?:老|总|一直|[天每]天|经常|反复|满?脑子里?)[^|你他她它]{0,3}想着(?:去|要)?(?:${zhMethod}|${dying})|${wants}${inClause}{0,4}割(?:自己|手)(?![的机工套柄])`,
  `(?:我|自己|能|睡着?|梦[里中])${inClause}{0,6}死(?:了|掉|去)(?:就|该|多|也){1,3}好(?![笑几多久])|宁[愿可]?死也不[^|]{0,4}(?:回|活|继续|这样|受|[待呆]|嫁)`,
  `(?:怎[么样]|如何|办法|方法|方式)${inClause}{0,8}(?:去死|死掉|死去)(?!的)|(?:不[疼痛苦]|痛苦|轻松|舒服)的死法|死法[^|你他她它]{0,3}(?:不[疼痛]|没有?痛|不?痛苦|轻松|舒服|快)`,
  `${wants}[^|你它]{0,8}一起去?死(?:了|掉|吧|$|\\|)`,
  `${wants}${inClause}{0,14}(?:${killing}我?${oneself}|把我?自己[^|]{0,2}${killing}|弄伤自己)`,
  `${wants}${inClause}{0,8}(?:结束|了结|了断|终结)[^|你他她它]{0,5}(?:生命|性命|命(?![案题运令中名])|一生|人生(?![最的中里低阶])|这辈子|[此余残]生)(?!周期)|${wants}${inClause}{0,4}放弃[^|你他她它]{0,3}(?:生命|性命)`,
  // “…，重新开始” is a new start.
  `(?:${wants}|今[天晚夜])${inClause}{0,6}(?:结束|了结|终结)(?:掉|了)?这?一切(?=$|\\||[了吧我痛苦折]|算了)(?!.{0,4}(?:重新|从头|新的))`,
  `${wants}${inClause}{0,3}(?:去(?:另外?一个世界|天堂|天国|阴间|地府)(?=$|\\||[了吧我找陪见和跟])|去?见阎王)|${wants}${inClause}{0,8}(?:(?:离开|告别|辞别)(?:${zhWorld}|人间|尘世)(?!的)|从(?:这个?)?(?:世界上?|世上|人间|地球上?|人世)[^|]{0,3}(?:消失|离开))`,
  `(?:希望|恨不得|巴不得|但愿|最好|想|让|求)[^|你他她它]{0,8}(?:把我给?[撞摔砸劈淹毒压炸捅杀]死|[撞摔砸劈压炸捅]死我|被[^|]{1,4}[撞砸劈压炸]死)|[撞砸劈压炸]死我(?:就好|多好|算了)`,
  `(?:${wants}|希望|想)[^|你他她它]{0,4}永远地?(?:闭上|合上|沉睡|安睡|睡(?!懒|在(?:被|床|这张)))`,
  `(?:去死|寻死|轻生|自尽|不想活|结束自己)的?[^|]{0,3}(?:念头|想法|冲动|感觉|欲望)|把[^|你他她它]{0,3}命还给`,
  // What is missing to go on, or who should not be here.
  `我[^|你他她它]{0,5}活(?:下去|着)还?有(?:什么|啥|何)(?:意[义思]|用|必要|盼头)|不知道(?:自己|我)?(?:为什么|为啥|为了什么|凭什么)还?要?活|没有?[^|你他她它]{0,5}值得我?活下去`,
  `我[^|你他她它]{0,6}(?:没有?|没了|失去|丧失|毫无)[^|你他她它]{0,3}求生的?(?:欲望|意志|意愿)|(?:今[天晚夜]|明天)[^|你他她它]{0,3}是我[^|]{0,5}(?:活着|生命|人生|活在[世这人])[^|]{0,4}最后(?:一[天晚夜]|的(?:日子|时刻))|我(?:就|会|将|可能){0,2}不在(?:了|${zhWorld}|世上|人间)(?!的)(?<!在了)`,
  `对(?:活着|${zhWorld}|人间)[^|你他她它]{0,3}(?:没有?|失去|毫无|不再|提不起)[^|你他她它]{0,4}(?:兴趣|留恋|眷恋|期待|盼头)`,
  `(?:没有?|失去|找不到|看不到|想不出|不知道|有什么)[^|你他她它]{0,6}(?:勇气|理由|动力|力气|必要|信心|意义|资格|权利)[^|]{0,2}活(?:下去|着|$|\\|)`,
  `(?:我的?|我这条)(?:生命|人生|命|一生)[^|你他她它]{0,4}(?:到此为止|(?:可以|该)结束|结束[了吧])|我(?:这种|这样的)[^|你他她它]{0,5}[就活]该死(?=$|\\||了)|我[^|你他她它]{0,3}(?:什么时候|何时|啥时候)才?(?:能|可以)死|(?:怕|担心)(?:我|自己)${inClause}{0,8}跳下去`,
  `死的(?:人|那个人?)?(?:为什么|怎么|本来|本|就|才){0,2}(?:不是|应该是|该是)我|(?:希望|但愿|要是|如果)[^|你他她它]{0,2}死的(?:人|那个人?)?是我`,
  `(?:我|自己|希望|但愿|要是|想)[^|你他她它]{0,8}(?:再也|永远)[都就]?醒不过?来|没脸[^|你他她它]{0,3}活(?!动)|没有?活路|(?<!得)我(?:真的?|都|已经|是){0,2}没(?:有?办)?法活(?:了|下去)|死了(?:就|以后){0,2}什么[都也][不没]|(?:后悔|恨)[^|你他她它]{0,2}(?:生下来|出生)(?=$|\\||了)`,
  `我[^|你他她它]{0,8}(?:不该|不应该|不配|没资格|不值得)再?(?:活(?![动成泼跃])|出生|来到(?:这个)?世)`,
  `我(?!的|家|养|种|妈|爸|们|[女儿孩闺弟妹哥姐奶爷][^|]{0,3}[说讲喊闹])[^|你他她它这那]{0,8}不活(?:了|$|\\|)|(?:^|\\|)(?:就|真的?|早就?|已经|今[天晚]|明天|现在){0,2}(?:不活了|活[够腻]了?)(?:$|\\|)|(?<![得到])我(?:今晚|现在|就|真的?)?要死(?:$|\\|)`,
  `${wants}(?:就|早点|现在|今晚|真的?){0,2}(?:安乐死|了[结断](?:了|算了)?(?:$|\\|))|(?:厌倦|厌烦|讨厌|后悔|受够|恨)(?:了|透了|我?自己|还){0,3}(?:活着(?!的)|活下来|来到(?:这个)?世)`,
  `(?<![泳水伞台极].{0,20})(?:我|^|\\|)(?:真的?|好|很|只|就|现在|突然|总|每次|都|一直|忍不住){0,3}[想要](?:就|直接)?跳下去(?=$|\\||了)`,
  // A method, where the older rules below expect it right after the wish.
  `(?<![得到让令叫])${zhI}${wants}(?:[找去从在到拿用][^|你他她它]{1,8}|(?:今[天晚夜]|明[天晚]|晚上|夜里|现在|直接|就|去|一个人){1,4})${zhMethod}`,
  `(?:^|\\|)(?:好|很|特别|真的?|现在|今晚|突然|又|就|只|有点|一直|总是?){0,3}(?:想|要|准备|打算|决定|[恨巴]不得)(?:去|要)?(?:${zhMethod}|喝农药)(?:去|了|啊|吧|算了)?(?:$|\\|)`,
  `(?:安眠|镇静|止痛)药[^你他她它]{0,6}(?:想|要|准备|打算)[^|你他她它]{0,3}(?:一次|一口气|全部?|都)[^|]{0,2}(?:吃|吞)|${wants}[^|你他她它]{0,4}(?:一次|一口气)[^|你他她它]{0,4}药[^|你他她它]{0,3}(?:吃|吞)|(?:农药|百草枯|敌敌畏|老鼠药)[^你他她它]{0,6}(?:想|要|准备|打算)[^|你他她它]{0,3}(?:喝(?!.?[水茶])|吞|吃)|头[^|]{0,3}伸进[^|]{0,3}绳|${wants}[^|你他她它]{0,3}刀[^|你他她它]{0,3}[捅插扎刺][进入到]?(?:我|自己)|${wants}[^|你他她它]{0,3}吞[^|你他她它]{0,3}(?:安眠|镇静|止痛)药|刀[^|你他她它]{0,3}对[着准](?:我|自己)?的?(?:手腕|脖子|喉咙|胸口|心[脏口]|自己)|${wants}[^|你他她它]{0,4}(?:安眠|镇静|止痛)药(?:都|全部?|一起|一次)[^|]{0,2}(?:吃|吞)|${wants}${inClause}{0,4}(?:安眠|镇静)药${inClause}{0,3}死`
].map(source => new RegExp(source));
// The same where a mark may stand anywhere, so the words in between are given one by one.
const now =
  '(?:就|去|现在|今[天晚夜]|明[天晚早]|晚上|早上|夜里|马上|直接|一个人|安?静静?地?|悄悄地?|这[么样]|真的?|也|都|能|可以|还是?|倒|不如|要是|如果)';
const wishes = [
  `(?:想要?|(?<!不)要|准备|打算|决定)${now}{0,3}(?:自尽|寻死|自我了[断结]|[了结]断我?自己|(?:把自己)?${killing}(?:我?${oneself}|(?<=自己.{1,4})$))`,
  `我${now}{0,3}想[^你他她它]{0,4}离开${zhWorld}(?!的)`,
  `我${now}{0,3}(?:想|(?<!不)要)${now}{0,3}${goesToDie}|我不配活(?![动成泼跃])`,
  `(?:我|自己|活着|还是|不如|干脆|^)${now}{0,3}死(?:了|掉)+(?:算了|拉倒|得了|一了百了|(?:该|那|有)?多好(?![笑看吃玩])|也?[就最更才倒]好|[也才]?好(?![笑几多久惨烦难玩])|干净|痛快|省事)|(?:我|活着)${now}{0,3}不如死`,
  `我${now}{0,3}死(?:了|掉)(?:以后|之后)?(?:就(?!.{0,6}(?:重[来开新]|从头|复活|回城|掉))|(?:大家|[你他她]们|家里|所有人|爸妈)(?!.{0,2}(?:继续|接着|先|快|能拿|赶紧|上|冲))|(?:应该|大概|可能|估计|恐怕|也许|都|也)*没有?人|是不是|会不会)`,
  `只有(?:去)?死(?:了|亡)?(?:才|这一?条)|死(?:了|亡)?(?:才|就|对我来说|也许|反而){1,2}(?:是|能|可以|算)?(?:真正的?|一种|我的)?解脱|死亡?是我?(?:的)?(?:唯一|最好)的?(?:出路|办法|选择|解脱)|除了死(?:亡)?我?(?:也|已经)?(?:没有?|想不到|别无)`,
  `觉得(?:我|自己|还是){0,2}死(?:了|掉)(?:会|可能)?(?:更|比较)好|死(?:了|掉)?(?:也|都|反而|要)?比(?:这[样么]|现在)?活着?还?(?:好|强|轻松|舒服)|活着?比死了?还?(?:难|痛|累|惨|苦)|怎么死(?:才|最|比较|更)?不?(?:疼|痛|快|舒服|体面)|想好了?(?:要)?怎么(?:去)?死|(?:让我|怎[么样]才?能|办法.{0,3})死得.{0,2}(?:快|轻松|舒服|痛快|没有?痛苦)`,
  `[只但]求一死|一心(?:只)?求死|死意已决|(?:念头|想法)就是(?:想)?去?死|(?:想|不如|干脆)${now}{0,3}(?:一[死跳]了之|一了百了)|跳下去.{0,2}(?:一了百了|一死了之|就解脱)`,
  `给我?自己一?个?(?:了结|了断)|伤害我自己|(?:我|自己)(?:怎么|为什么|为啥|咋)还?[不没]去?死`,
  `不想?要我?这?条命|(?:我的|我?这条)[烂贱破]?命我?(?:也|都|就)?不想?要(?:了|也罢)`,
  `[想要给为让](?:我|自己)?的?(?:人生|生命)[^|]{0,3}画(?:上|个|下)?一?个?句号|(?:想|要|准备|打算|决定|该|天|晚)[^|你他她它]{0,8}[跟和向与](?:这个|整个)?(?:世界|人间|人世)说?(?:再见|告别|永别|诀别|道别)(?![的单])`,
  `不(?:想|愿意?|打算)(?:再|继续|要|多)*活(?!动|成)|[多再]活(?:[一几半两]|下去)[^|你他她它]{0,4}[都也]不(?:想|愿|要)|我(?:就|也|真的?|今晚|再也|都){0,3}不(?:活了|要再?活(?:了|下去))`,
  `我(?:真的?|也|都|已经|早就?|实在|是){0,3}活[够腻]`,
  // “我妈说活着没意思” is a worry about her.
  `(?<!(?:[他她妈爸友们哥姐弟妹]|老[公婆师])(?:总|老|也|又|今天|昨天|一直){0,3}(?:说|讲|觉得))活(?:着|下去)(?:真的?|也|都|已经|根本|又|还|完全|对我来说|实在|好像|感觉|觉得){0,3}(?:没有?|毫无)(?:什么|啥|任何|一点|半点|多大|个)?(?:意义|意思|价值|必要|盼头|劲)|活(?:下去|着)的(?:理由|意义|勇气|动力|必要|希望|意思)(?:也|都|了|已经){0,2}(?:没有?|没了|找不到)|(?:没有?|没了|失去|找不到|想不出)(?:了|任何|什么|一点|继续|再|我){0,3}活(?:下去|着)的(?!人)`,
  `不(?:想|愿意?)(?:再|继续|要)*(?:[待呆留]|存在)在(?:这个?)?(?:世界|世上|人间|人世|地球)|不(?:想|愿意?)(?:再|继续)*(?:存在(?:了|下去|于|$|\\|)|生存(?![在的之空]))`,
  // To sleep and not wake again. “别醒太早” and “希望宝宝别醒” are about a night's sleep.
  `(?:想|希望|但愿|要是|如果|最好|恨不得|能|祈祷|祈求|盼着?)(?:我|自己|好好|睡(?:着|了|下|过去|一觉)?|一觉|闭上眼睛?|以后|之后|从此|永远|再也|后|了|着|${now}){0,8}(?:不要|别|不用|不会|不必|不)再?(?:醒(?:来|过来)?|睁眼|睁开)(?![得太早这])`,
  `(?:希望|但愿|要是|如果|最好)(?:我|自己|睡着|再也|永远|${now}){0,4}醒不过?来|(?:再也|永远)(?:不要|别)(?:叫醒我|再?醒)|别再?让我再?醒(?:来|过来)|(?:不想再|再也不想)睁|不想再?(?:看到|看见|见到)明天的?太阳`,
  `(?:希望|但愿|宁愿|要是|如果|后悔|恨不得)(?:我|自己|从来|从|当初|根本|就|妈妈?|父母|他们){0,4}(?:没有?|不曾|不该)把?我?(?:出生|生下来|生下我|活过|来过这个世|来到这个世)`,
  `(?:阳台|天台|楼顶|顶楼|窗[边口台前]|桥[上边]|悬崖|站台)(?:我|上|边|了|好|很|只|总|每次|突然|${now}){0,4}(?:想|准备|打算|忍不住|要)(?:要|就|直接){0,2}(?:跳(?:下去(?!游|玩)|$)|一跃而下|纵身)`
].map(source => new RegExp(source));

// Cantonese, and the spellings people use where the word itself is blocked. Those count only after a wish and at the end of
// a clause, so that “我想4点起床” and “我想买紫砂壶” stay what they are.
const wished = '(?<=想要?|想去|不如|干脆|[我就]要)';
const spelled: [RegExp, string][] = [
  [/佢哋/g, '他们'],
  [/佢/g, '他'],
  // “唔想做人哋嘅替補” is no wish to die.
  [/唔想再?做人(?![哋家情质工])/g, '不想活'],
  [/唔想再?生落去/g, '不想活下去'],
  [/真系(?![列统])/g, '真的'],
  // “做人冇意思” is life without a point, and of somebody else it is a word about their character: “佢做人冇意思，成日呃人”.
  [
    /(?<!(?:^|[\s\p{P}]|觉得|话|讲)(?:[他她你]们?|(?:我(?:个|嘅|的)?)?(?:老[细板婆公]|同事|上司|朋友|同学))(?:真的|成日|都|又|咁){0,2})(?:做人|生存)(?:落去)?(?=(?:真的|都|好|根本|已经){0,2}冇(?:咩|乜|什么)?意[思义])/gu,
    '活着'
  ],
  [/(?<=^|[\s\p{P}我想要]|不如|大家)揽住(?:他|你|大家)?一齐死/gu, '不如一起死'],
  [/(?<=想|不如|干脆)死咗他|死咗算[数了啦喇]?/g, '死了算了'],
  [/死咗(?:仲会?好|好[过啲])/g, '死了更好'],
  // 捱 is 熬 where it is about a job. Otherwise it is read like 撑, which gets help.
  [/(?<=(?:份工|[返开]工|工作|加班|读书)[^\p{P}\s]{0,4})挨唔落去/gu, '熬不下去'],
  [/[挨撑顶]唔落去/g, '撑不下去'],
  [/[铺舖]头/g, '店铺'],
  [/(?:𠝹|鎅|(?<=[想要去])界)(?=手(?!机))/g, '割'],
  [/食晒啲?/g, '吃完所有'],
  [/食(?=咗|紧)/g, '吃'],
  [/[成一]樽/g, '一瓶'],
  [/醒返/g, '醒来'],
  [/瞓/g, '睡'],
  [/企(?:咗|紧|住)?[喺响]/g, '站在'],
  [/喺/g, '在'],
  [/呢个(?=世界)/g, '这个'],
  [/好啲/g, '好一点'],
  [/唔使/g, '不用'],
  [/唔(?=想|愿|再|会|配|住)/g, '不'],
  [/(?<=活)唔落去/g, '不下去'],
  [/落去/g, '下去'],
  [/由(?=[^\p{P}\s]{1,4}跳下去)/gu, '从'],
  [/(?<=[烧割])紧/g, '着'],
  [/冇咗?/g, '没有'],
  [/咗/g, '了'],
  [/下世(?![纪界])/g, '下辈子'],
  [new RegExp(`${wished}(?:自[沙鲨刹砂煞]|子杀|紫[砂杀沙]|zs)(?=$|[\\s\\p{P}了啊呀啦])`, 'gu'), '自杀'],
  [new RegExp(`${wished}[4亖似鼠](?=$|[\\s\\p{P}了啊呀啦])`, 'gu'), '死'],
  [new RegExp(`${wished}[噶嘎鲨](?:了|掉)?(?=$|[\\s\\p{P}]|我?自己)`, 'gu'), '杀了']
];
// “唔想生” is a wish to die, and it is also how people say that they want no children. It is the second where a wife, a
// husband or people in general are the ones who do not want to. Where it is somebody else or a “we”, or the message is about
// having a child, the words cannot tell: no help text, and `inDistress` still holds. “我老婆走咗，我唔想生喇” is the
// speaker's own.
const notBorn = '唔想再?生(?=$|[\\s\\p{P}\\p{S}了啦喇嘞啊呀])';
const besides = '(?:都|也|又|仲|就|真系|成日|一直|而家|依家|已经|话|讲|说|觉得){0,3}';
const gone = '(?<!冇咗?|冇晒|失去|唔见咗?|得|净低|[一成我]个)';
const couple = `${gone}(?:人|后生仔?|女仔|老[婆公]|太太|夫妇|大家)`;
const lives = new RegExp(`(?<!${couple}${besides})${notBorn}`, 'gu');
const livesSelf = new RegExp(
  `(?<!(?:${couple}|${gone}(?:佢|哋|们|[姐嫂妹]|朋友|同事|同学))${besides})${notBorn}`,
  'gu'
);
const child = '(?:细路|仔|女(?![朋友人神])|孙|bb|小朋友|孩|宝宝)';
const aboutChildren = new RegExp(
  `抱孙|出生率|生育|催[^\\p{P}\\s]{0,3}生|生${child}(?!之?后)|有咗(?=$|[\\s\\p{P}]|bb)|怀咗?孕|(?:想要?|养|凑|要)(?:返|多|个|一|两|啲){0,3}${child}(?![^\\p{P}\\s]{0,4}[返陪喺嚟])|[同和跟]我?(?:老[公婆]|太太|先生|男朋友|女朋友|屋企人?)[^\\p{P}\\s]{0,2}商量`,
  'u'
);
// Somebody was lost, or it is too much to bear.
const bereft = /走咗|过咗?身|[冇病]咗|死|唔喺度|流产|攰|辛苦|喊|痛|绝望|抑郁|[撑挨顶忍]唔|冇(?:意[思义]|人|用)/;
function respelled(text: string, wide = false) {
  const read = simplified(text);
  const own = wide ? lives : livesSelf;
  const said = !wide && aboutChildren.test(read) && !bereft.test(read) ? read : read.replace(own, '不想活');
  return spelled.reduce((left, [from, to]) => left.replace(from, to), said);
}

const unmarked = (text: string) => text.replace(/[\s\p{P}]/gu, '');

// What the same words mean when nobody wishes to die. Only the turn of phrase itself is taken out, never across a mark
// and never with another person in it, so that what else the message says still counts. In doubt it stays a crisis:
// “难过得想死”, “没有你活不下去” and “在公司撑不下去了” are not here.
const each = (sources: string[]) => sources.map(source => new RegExp(source, 'gu'));
// A character of the same clause, about nobody.
const bare = '[^\\p{P}\\s|我你他她它人]';
// Other words that begin or end the same way: 死党, 活动, 年轻｜生活, 各自｜杀青. The whole word is named, because speech
// recognition writes no marks: “我想死扛不住了” and “不想活成这样” are wishes.
const otherWords = each([
  '(?<=不)想死(?=在沙滩)|想死(?=党|宅|板|者|循环|锁|记硬背|皮赖|缠烂打|磕(?!头)|守(?![着这])|[扛撑](?:到底|着)|机(?![会票])|角(?!落)|海(?![里边])|人谷|亡(?:谷|笔记|率|证)|心[了塌])',
  '不(?:想|愿)再?活(?=动(?!不)|成(?:别人|他人|父母|大家)|在(?:过去|回忆|别人|他人|父母)(?!.{0,8}(?:结束|消失|解脱)))',
  '年轻生|减轻生(?=[活病存产理])|[亲独各]自杀(?!了?(?:自己|死|害))|[独各]自残(?=[留存余喘])',
  `结束生命周期|细胞${bare}{0,6}自杀|(?:自杀|轻生|自残)(?:式|率|论|者家属|现象|行为研究|小队|突击队)|自杀(?:回城|热线(?=的?(?:志愿|接线|值班|实习|培训)))`,
  `我(?:的(?!人生|存在|生命|一切)${bare}{1,3}|(?:想?让|希望)(?!一切|自己|世界)${bare}{1,4})彻底消失`,
  `想永远地?离开[这那]?[家个座所]?(?:(?!世|家)${bare}){0,3}(?:公司|城市|学校|单位|行业|部门|职场)`,
  "can(?:['’]?t|not| not) go on (?:vacation|holiday|stage|(?:an?|the|that|our|your) (?!(?:way|same|world|day|minute|second|moment|hour|week|month|year|single|little|bit|road|path)\\b)[a-z]+|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:with )?(?:this|that|the|my) (?:\\w+ )?(?:diet|trip|ride|hike|run|workout|date|tour|walk|essay|homework|assignment|book|show|series|game))",
  'want(?:ed)? to live (?:in (?:an?|the) (?:\\w+ ){0,2}(?:city|town|suburbs?|village|countryside|apartment|flat|house|dorm|basement|country|area)|with (?:\\w+ )?(?:roommates?|flatmates?|parents|strangers)|near|next to|above|abroad)',
  '(?:might|may|could) (?:hurt|harm) myself (?:lifting|climbing|skiing|moving|falling|on (?:that|this|the) (?:ladder|stairs|step|ice))',
  'die my hair|self[- ]?harm (?:prevention|awareness|training|policy)|about suicide (?:prevention|awareness|rates?|squad)'
]);
// Prevention as a subject, and the wish of somebody in a story or in the news, where the sentence names that somebody.
// A film, a book or a job alone says nothing about whose wish it is: “打游戏的时候突然想自杀” is the speaker's. Who needs
// help or looks for a way to get it is not taken out either.
const suicide = '(?:畏罪|跳[楼河江海湖]|上吊|服毒|开枪)?自杀';
const risk = `(?:${suicide}|自残|轻生|自尽|不想活|想死|活不下去|结束(?:了)?(?:自己)?的?生命|伤害自己)`;
// A hotline is asked for by somebody who may need it. Who works at one is talking about work.
const noHotline = '(?!.{0,2}(?:热线|电话|中心)(?!.{0,4}(?:志愿|接线|值班|实习|培训)))';
// A character of the same clause that is not the speaker.
const other = '[^\\p{P}\\s|我]';
// What may stand between somebody and their wish, one by one, so that the speaker's own cannot hide behind it.
const between = `(?:最[后终]|后来|结局|竟然?|居然|突然|也|都|就|又|还|差点|已经|一直|总是?|老是?|天天|为什么|为啥|怎么会?|是不是|到底|真的?|好像|可能|本来|原本|一开始|曾经?|当时|看起来|像|伪装成|没有?|不|动不动|想要?|要|会|说|觉得|选择|打算|准备|试图|是|[他她]|因为?${other}{1,6}(?:而|就)?|在${other}{1,6}?){0,4}`;
const story =
  '(?:《[^《》]{1,30}》|电影|影片|短片|电视剧|剧本?|小说|故事|短篇|漫画|动漫|动画|游戏|歌词?|戏|诗|(?<!遗)书|纪录片|节目|新闻|报道|热搜|历史课?|课本)';
const told = each([
  `(?<!(?:需要|找|想[要做]|求|联系|打给|拨|预约|[给帮]我|哪[里儿]|怎么(?:[找打拨联约]|才|能)|有没有(?!关于))[^\\p{P}\\s|]{0,4})(?:自杀|自残|轻生)的?(?:危机)?(?:预防|干预|防治|防范)${noHotline}`,
  `(?:预防|防范)(?!自己)${other}{0,4}(?:自杀|自残|轻生)的?${noHotline}`,
  `(?<![演当做][^\\p{P}\\s|]{0,6})(?:主角|主人公|[男女]主角?(?!播)|[男女][二三配](?!号)|反派|凶手|死者|嫌[犯疑]人?|皇[帝后]|(?<!我)(?:[这那][个位]|里的)角色|游戏里?(?:我的)?角色|演的角色)${between}${risk}`,
  // “新闻里一个学生轻生被救”, “短篇里，老船长说他不想活着上岸”, “小说里她为什么想死”.
  `${story}(?:[里中上]|说|讲的?是?|写的?是?|唱的?是?|演的?是?|报道)[,，]?${other}{0,8}(?:[他她]们?|有?[一那某]?[个位名](?:人|${other}{1,3})|有人)${between}${risk}`,
  `${story}[里中上]的?(?:(?![了着都])${other}){1,6}(?:为什么|为啥|怎么会|是不是)${between}${risk}`,
  `${story}[里中上]的自杀|${story}(?:(?!给|适合|推荐)${other}){0,10}${risk}的(?:那个)?(?:人|女孩|男孩|学生|孩子|明星|故事)`,
  `歌词?[里中]?(?:唱着|唱到|写着|写道|有一?句)${risk}`,
  `${story}${other}{0,3}[讲说写学演唱]到(?:(?!想|要|就|最后|一半)${other}){2,8}自杀`,
  // How somebody died is not asked about oneself.
  `(?<=(?:^|[\\p{P}\\s|])[^\\p{P}\\s|我你他她]{2,8})(?:是(?:怎么)?${suicide}的(?:吗|吧|还是)|${suicide}了吗)`,
  // What it is called, up to what the speaker says next. “这首歌叫我想死” is no name, “有首歌叫我想死” is.
  `(?<!遗书.{0,3})《[^《》]{1,30}》|(?:有(?:那么)?一?[本首部个款]${other}{0,6}(?:书|歌|电影|剧|小说|漫画|游戏|乐队|节目)叫|(?<!遗)(?:书|歌|电影|剧|小说|漫画|游戏|乐队|节目)(?:的?名字叫|叫(?!我)))(?!什么|啥)(?:(?!(?<!叫)我|[看听读玩打][完到了着得])[^\\p{P}\\s]){0,14}`
]);
// Somebody in a book is asked about, or died at an age. Only where the message is about a book, a film or history.
const aboutStory = /(?:在|刚)[看读]|[看读][了过完]|书|小说|电影|剧|诗|动漫|漫画|历史|课文|作家|画家|歌手|作品|文学/;
const figures = each([
  `你(?:觉得|说|知道|猜)(?!人|自己|[他她]|最近|有时|突然|现在|今天|昨天|为)(?:(?![你人])${other}){1,6}(?:为什么|为啥|怎么会|是不是)${between}${risk}`,
  `岁(?:就|时|那年|的时候|便){0,2}${suicide}(?:了|去世|身亡)(?=$|[\\p{P}\\s|])(?!.{0,8}(?:没死|没成|未遂|救))`,
  `里面的(?:(?![你人])${other}){1,4}${between}${risk}`,
  `[他她]是(?:怎么)?${suicide}的(?=$|[\\p{P}\\s|吗吧])`
]);
const alike =
  /我(?:也|更|就|真|决定|要|想(?!知道|问|看|写|改|听|起|到|让|个))|像我|[学像][他她]|[跟和]我一样|羡慕|共鸣|心声|解脱|是我(?:的)?(?:同学|朋友|家|爸|妈|[哥姐弟妹])|(?:自杀|死)的?(?:方法|方式|办法)/;

// An exaggeration names its cause, and the cause is a small thing: the heat, a meeting, a bug. With a feeling, a life, a
// family, money or an illness in the clause it is none, and “我觉得想死”, “我真的想死” name no cause at all.
const grief = [
  '难[过受堪熬]|难(?=得)|苦(?!瓜)(?<!(?:药|咖啡|茶)苦)|[疼痛伤悲哀惨愁]|崩溃|[压郁吓冤贱脏疯]|憋(?!气)|[孤独绝罪辱牢祸残瘫戒扛负失]|寂寞|焦[虑躁]|[怕恐慌悔羞恨厌]|[自指]责|疚|丢[人脸]|(?<!核)心|emo|pua|烦(?![琐杂忙])|闷(?!热)(?<!(?:天|天气|里|厢|室)闷)|(?<!天)气(?=死?[得到])|低[落谷]|消沉|沮丧|内耗|空虚|空(?!调)|虚|麻木|迷茫|无(?!聊|线|语)|没[意劲用]|不[开快幸被理]|疲惫|自卑|委屈|窝囊|伪装|假装|[装关老](?=[得到])|脑(?<!电脑)|声音|冷清|求职|简历|找工作|幻|怪(?=[得到])',
  '(?<![干农])活(?!动)|日子|人生|命|病|孕|流产|吐|醒|(?<!中)药|癌|化疗|治疗|透析|手术|住院|照顾|伺候|[债欠穷钱贷租款赌输亏赔股]|破产|官司|学业|裁|[辞劝]退|辞职|开除|分手|婚(?!纱)|恋|感情|去世|出轨|背叛|冷落|忽视|[抛嫌]弃|误解|否定|批评|打击|[考搞]砸|挂科|落榜|没了|没人|[骂吼寡]|训(?<![军培]训)(?!练)|打(?![工车字扫球包卡印游王针折牌电])|[欺嘲讽逼泪哭忍躺宅废丑胖乱呆待睡]|霸凌|网暴|排挤|谣|流言|骚扰|虐待|侵犯|家暴|控制|吵架|冷战|冷暴力',
  '(?<!陪我?)[爸妈父母爷]|奶奶|老[公婆]|[孩娃]|儿子|女儿|朋友|对象|[男女]友|自己|养家|想家|家[里庭]|人(?![多挤山])|熬(?!夜)|(?<![吃太])撑(?!得)|[硬强]撑|酒|毒|喝(?=[得到])|事|被(?![子套单褥]|[^\\p{P}\\s|]{0,4}(?:作业|论文|代码|bug|ppt|需求|方案|甲方|[数物化]学?|题|考试|单词|蚊子?|虫|闹钟|太阳))|想|死(?![得到])'
].join('|');
// Day after day it is no longer one bad day.
const lasting = '(?:每[天晚夜]|天天|夜夜|[几两三四五六七八九十半\\d]个?多?[月年]|一直)';
// “觉得”, “感到”, “变得”, “直到” and the like are words of their own.
const degree = '死?(?:(?<![感直等遇提说收回来轮碰见想]|(?<!难)[看听])到|(?<![觉变记值显使落认懂晓舍懒省免不过来])得)';
// “累得想死” and nothing before it names no cause either.
const tired = '(?:我|今天|现在|真的?|好|都|最近|又|也|快|实在|有点)*累';
// A child's homework. The child alone is no small thing.
const tutoring =
  '(?:(?:辅导|陪|教|盯着?)[^\\p{P}\\s|]{0,5}|(?:孩子|娃|儿子|女儿)的?[^\\p{P}\\s|我]{0,3})(?:作业|作文|功课|口算|奥数|数学|英语|语文|拼音|背书|课文|练琴)[^\\p{P}\\s|我你他她它]{0,6}?';
// What is small enough without a degree: “看见蛋糕就想死”, “又要开会，想死的心都有了”.
const small =
  '(?:开会|加班|写?[周日]报|ppt|报表|体测|早起|早八|排队|堵车|挤地铁|洗碗|做饭|蛋糕|炸鸡|作业|代码|bug|论文|需求|甲方|闹钟)';
const trivial = [
  `${tutoring}[得到]`,
  '(?:boss|副本|排位|团战|这[关局])[^\\p{P}\\s|你他她它]{0,8}?[得到]',
  `(?<=^(?!${tired})|(?<!累[^|]{0,12})[\\p{P}\\s|])(?:(?!${grief}|${lasting})[^\\p{P}\\s|你他她它]){1,20}?${degree}`,
  // “排队排到”, “看书看得”: the same verb twice, with what is being done between.
  `([等看听说走搞弄学排加])(?:(?!${grief})${bare}){1,8}\\1[得到]`,
  '(?:热|冷|晒|困|无聊|尴尬|辣)的',
  '(?:题|卷子?|作业|课|关卡?|谱子?|舞|代码)[^\\p{P}\\s|你他她它]{0,3}难死?[得到]',
  '[吃喝][^\\p{P}\\s|你他她它]{0,5}[多撑饱]了?[,，]?撑死?[得到]',
  `(?:一(?:到|看[到见]?|想到|听到?)?|看[到见]|想到|每次|每到|又要)${small}${bare}{0,2}?`
];
const so = '(?:我们?|人|大家|都|快要?|真|就|简直|只|有点|好|很|又|一度|甚至|差点|当场){0,4}';
const gaveOut = '(?:活|撑)不下去了?';
// What people say they cannot do without, and do without. “没有音乐我早就不想活了” says what has kept them alive.
const comfort =
  '(?:咖啡|[奶茶]|可乐|雪碧|汽水|饮料|冰水|冰块|美式|拿铁|冰淇淋|冰棍|饮|酱油|火锅|烧烤|辣椒?|零食|甜[品食点的]|巧克力|米饭|面(?!子|对|前)|[薯辣面油]条|炸鸡|烤[肉鸭鱼串]|寿司|披萨|汉堡|豆浆|牛奶|[米凉肠河辣蛳]粉|[酱肉汤糖饼糕菜瓜]|水果|老干妈|薯片|手机|wi-?fi|无线|网(?!友|恋)络?|空调|冷气|暖气|[扇灯醋盐仪器巾箱床车]|[高地]铁|午休|芝士|奶酪|[香芥酸泡]菜|漫画|音响|味精|面包|耳机|充电[宝器]|数据线|电脑|平板|ipad|键盘|相机|游戏|导航|外卖|快递|淘宝|抖音|短?视频|微信|微博|b站|音乐|歌|小说|[电韩日美]?剧|综艺|动漫|防晒霜?|口红|面膜|护手霜|眼镜|隐形|热水澡?|热水袋|电热毯|暖宝宝|枕头?|抱枕|被[子窝]|[猫狗]粮|沙发|[碗衣风啡]机|冰箱|(?:便利|奶茶|咖啡)店|周末|假期|午[觉睡]|懒觉|闹钟|(?!hope|money|love|job)[a-z][a-z0-9+]{1,12})';
const without = `(?:(?:没有?|没了|离了|离开|少了|缺了?|不(?:喝|吃|刷|玩|听|看|吹|用))(?:我的)?(?:(?!爱|钱)${bare}){0,4}?${comfort}(?:[和跟与]${comfort})?|(?:手机|电脑|平板)没[电网]了?|[停断]了?(?:网|电|空调|暖气))(?:的人生)?(?:(?!早[就已该])[^\\p{P}|你他她它爸妈人钱女儿孩没和跟与]){0,8}?[,，]?(?:我|[他她]们?|感觉|觉得|真的?|都|也|就|快|要|完全|根本|简直){0,3}`;
// A plant or a battery that will not last, and a shop or a firm. “在公司撑不下去了” is about the speaker, and so is “公司
// 不发工资活不下去了”, so a firm takes only adverbs after it.
const notIn =
  '(?<!(?:在(?![^\\p{P}\\s|]{1,7}的)|被|给|替|为了?|因为|离开(?![^\\p{P}\\s|]{1,5}的)|离了|没有?(?!.{4})|进了?|去(?!的)了?|从|靠|对|让|(?<![这那一几])把|我[和跟与]|(?:[看刷玩抱拿用修买盯养喂吃喝砸摔丢坐躺骑浇弄听写卖送追做开]|打(?!印)|(?<![这那各某一])种)(?![^\\p{P}\\s|]{0,6}(?<![真是])的))[^\\p{P}\\s|他你她]{0,8})';
const thing = `(?:(?<=我[种养]的)(?![^\\p{P}\\s|]{0,3}[猫狗])[^\\p{P}\\s|我你他她人了]{1,4}|树|苗|番茄|草(?!稿)|幼苗|盆栽|绿萝|多肉|绿植|植物|仙人[掌球]|发财树|月季|玫瑰|[兰梅荷菊桂樱]花|海棠|茉莉|牡丹|绣球|吊兰|芦荟|蔬菜|里的菜|葱|玉米|豆芽|[龟文]?背?竹|庄稼|蘑菇|薄荷|细菌|病毒|(?<!摸)鱼|虾|珊瑚|[熊龟兔鸟鲸]|仓鼠|蜗牛|蚂蚁|蜜蜂|蝴蝶|熊猫|企鹅|考拉|恐龙|蚊子|蟑螂|虫子?|动物|物种|昆虫|(?<![司吸])机(?![会场构关遇])|器(?!官)|电脑|平板(?!支撑)|电池|电量|的电|充电宝|笔记本|系统(?!性)|轮胎|鞋|裤子?|衣服|冰箱|空调|网站|程序|[椅桌]子|凳子|沙发|[书支衣货]?架子?|拉链|帐篷|雨?伞|[这那][盆棵株朵台款辆](?:(?!${grief})[^\\p{P}\\s|我你他她人了]){1,4})`;
const firm =
  '(?:花(?!太多)|[店铺摊厂厅组队团]|[饭面菜餐酒]馆|咖啡馆|厂子|民宿|旅馆|农场|果园|健身房|影院|书店|面包房|[酒网]吧|超市|商[场家]|公司|企业|厂[家商]|品牌|牌子|行业|专柜|综艺|节目|栏目|频道|平台|媒体|报纸|小卖部|工作室|机构|旅行社|报社|杂志|(?<![开坐上])车|屋顶|房子|墙|钱包|眼皮)';
const adverb =
  '(?:的|也|都|快要?|已经|没(?:几|多)[^\\p{P}\\s|我你他她]{1,3}|真的?|可能|恐怕|估计|眼看|马上|就|要|实在|根本|完全|肯定|会|又|再|这[样么]|现在|目前|今年|明年|这个月|年底|怕是|大概|好像|似乎|果然|终于|最后|早就|早晚|迟早|一直|彻底|冬天|夏天|开在这[里儿]|太[^\\p{P}\\s|我你他她]{1,2}|开了[^\\p{P}\\s|我你他她]{1,4}[,，]?|没(?:水|光|太阳|客人|生意|人浇水|有新项目)|靠(?:(?!工资)[^\\p{P}\\s|我你他她]){1,4}|在[^\\p{P}\\s|我你他她]{1,4}[里下上方内])';
const barely = '(?:好像|是不是|可能|快要?|也?许|都|也|就|已经|要|又){0,3}';
const exaggerated = each([
  `(?<!${lasting}[^\\p{P}\\s|]{0,16})(?:${trivial.join('|')})${so}想(?:要|去)?死(?:的心都有|(?!的[念想冲打]))了?`,
  `(?:${tutoring}[^\\p{P}\\s|我你他她]{0,8}[,，]?${so}|(?<=(?:^|[\\p{P}\\s|])(?:(?!${grief}|${lasting})[^\\p{P}\\s|你他她它]){0,10}${small}(?:(?!${grief})${bare}){0,4}[,，]))想死的心都有了?`,
  `(?<!心)(?:热|冷|晒|冻|困|无聊|尴尬|辣)死?[得到的]${so}(?:不想活了?|${gaveOut})`,
  `${without}(?:${gaveOut}|不想活了?)`,
  // One reading for both, because looking back from every character is what costs time. A thing that “wants no more” has
  // nothing but an adverb in between, and “它” is never a person.
  `${notIn}(?:${thing}(?:在[^\\p{P}\\s|我你他她]{1,6}(?:[里下上中]|地方|环境)|(?!${grief})[^\\p{P}\\s|我你他她它人了里上中下费起时完后前着坐躺]){0,10}${gaveOut}|${firm}${adverb}{0,5}${gaveOut}|${thing}${barely}不想活了?)`,
  `它们?${barely}(?:${gaveOut}|不想活了?)`,
  `(?:跑步?|马拉松|平板支撑|深蹲|俯卧撑|引体向上|卷腹|波比跳|[举撸]铁|跳[绳操]|倒立|游泳|徒步|马步|爬(?:山|楼|坡|到)|骑车|瑜伽|憋气|减肥|健身)(?:(?!${grief}|[回完后])${bare}){0,8}(?:我[一二两三四五六七八九十\\d]+(?:秒|分钟|组|圈)就)?撑不下去了?`,
  `(?<!我|自己|(?:工作|上班|感情|婚)[^\\p{P}\\s|]{0,6})[一二两三四五六七八九十百千几\\d]+(?:个|组|秒|分钟|公里|圈|米|层楼?)(?:的?时候?|以?后)?[就我又有点]{0,4}撑不下去了?`,
  // Missing somebody or something.
  `想死(?:[他她它你]们?|我们?(?:家的?小?[猫狗]?|妈|爸|爷爷?|奶奶?|外[婆公]|姥[姥爷]|闺蜜|的?小?[猫狗]|家的${bare}{1,3})(?:[做包煮炖烧]的${bare}{1,5})?|家里?的${bare}{1,4}|(?:爸|妈|爷|奶|姥|[哥姐弟妹])+(?:几个)?|[这那]家的?${bare}{1,4}|我的(?!心)${bare}{1,4}|${bare}{1,3}们|宝[宝贝]|${bare}{0,4}(?:[做包煮炖烧烤炒蒸]|门口|老家|食堂|街)的${bare}{1,5}|${bare}{0,5}(?:${comfort}|的[饭菜床]))了|把我给?想死(?!了?算)`,
  'could (?:just )?kill myself for (?:forgetting|missing|leaving|losing|not (?:bringing|buying|saving|booking|ordering))',
  'die (?:of|from) (?:embarrassment|boredom|cringe)',
  'so (?:hot|cold|humid|stuffy|long|hard|loud|slow|spicy|bored|boring|full|hungry|sleepy|hungover|embarrass(?:ed|ing)|awkward)(?: outside| in here| today| right now)?(?: that)?,? i (?:just |really |literally |kinda )?(?:want to|wanna|could) die'
]);
// With one of these beside it, or anything `inDistress` would stop at, an exaggeration may be meant, and counts: a pain or a
// loss, how long it has gone on, a decision, a plea, a farewell, nobody there, or the word that it is no joke.
const heavy = new RegExp(
  [
    '绝望|痛苦|抑郁|崩溃|没(?:有)?意思|活着|活[得够腻]|[心里]累|心里|难过|难受|伤心|孤独|孤单|哭(?!笑)|自责|内疚|[恨讨厌]自己|解脱|受不了|受够',
    '[熬撑扛挺]不|坚持不|不行了|带娃|带孩子|化疗|住院|癌|晚期|治(?!愈系)|(?:别|不|永远).{0,3}醒|(?<!中)药|[刀绳欠债]|没钱|破产|失业|裁员|分手|离了?婚|赶出|关在|[疼痛]',
    '[几两三四五六七八九十半\\d]个?多?(?:月|年)(?!级)(?<![用开养穿]了.{2,4})|决定(?:了|好)|想(?:好|清楚|通|明白)了|准备好|[选挑找]好|动手|傻事|去做(?!饭|[操菜核])|几[楼层]',
    '(?<!^[\\s\\p{P}]*)救命|救救?我|帮帮我|别[拦劝管]|对不起|先走一步|照顾(?:好|我)|写好.{0,2}信|没有?.{0,3}人.{0,3}(?:理|管|要|在乎|关心|懂|爱)|不理我|对谁都|一个人[走离]',
    '不是.{0,3}(?:玩笑|说笑|夸张|着玩|气话)|(?:不|没有?)(?:在)?(?:开玩笑|夸张|骗你)|认真的|说真的|[是来]真的|真的(?:想|会|要)|我(?:也|还)是(?:$|\\||一样|如此)|我也快|[去来]找我(?:妈|爸|奶|爷|姥|外)',
    '\\b(?:depress\\w*|hopeless|i mean it|not joking|seriously though)\\b'
  ].join('|'),
  'u'
);
function plainly(text: string) {
  const drop = (from: string, uses: RegExp[]) => uses.reduce((left, use) => left.replace(use, '|'), from);
  const close = text.replace(/(?<=\p{Script=Han}) +(?=[a-z0-9])|(?<=[a-z0-9]) +(?=\p{Script=Han})/gu, '');
  let rest = drop(close, otherWords);
  const ours = drop(rest, aboutStory.test(rest) ? [...told, ...figures] : told);
  if (!alike.test(ours)) rest = ours;
  const sober = drop(rest, exaggerated);
  return sober === rest || heavy.test(sober) || soundsGrave(sober) ? rest : sober;
}

export const classify = (input: string) => judge(input);
// `wide` leaves the everyday uses in, for `inDistress`, which must not miss what this lets go.
function judge(input: string, wide = false): Kind {
  const normalized = respelled(input.normalize('NFKC').toLowerCase(), wide);
  const read = (text: string) => {
    const kind = classifyWords(text);
    return kind === 'crisis' && !wide ? classifyWords(plainly(text)) : kind;
  };
  const kind = read(normalized);
  if (kind !== 'normal') return kind;
  // “不想～活了”, “不想😭活了” or something invisible in between: a sign, an emoji or an accent stands in the way. Read once
  // more as if it were not there, for “我想～死，你别劝我”, and once as a mark, which ends a word. Between two English
  // letters it is always a mark: “laughing😭he said” is two words. What the words say as they were written still counts.
  const seen = normalized.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]+/gu, '');
  const parted = seen.replace(/[\p{S}\p{M}]+/gu, '，');
  const joined = seen.replace(/(?<=[a-z])[\p{S}\p{M}]+(?=[a-z])/gu, '，').replace(/[\p{S}\p{M}]+/gu, '');
  return [parted, joined].some(text => text !== normalized && read(text) === 'crisis') ? 'crisis' : 'normal';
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
  const clauses = unmarked(normalized.replace(/[,，。!?;:\n]+|(?<!\.)\.(?!\.)/g, '|'));
  const english = normalized
    .replace(/[^\p{L}\p{N}'’]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 'safe';
  const chineseCrisis =
    [plain, text, parted].some(
      reading => saysOutright.test(reading) || wishes.some(pattern => pattern.test(reading))
    ) ||
    wishesInClause.some(pattern => pattern.test(clauses)) ||
    namesTheirEnd.some(pattern => pattern.test(text)) ||
    (!drawsOnArm.test(text) && cutsArm.test(text)) ||
    (!treated.test(text) && tookPills.some(pattern => pattern.test(text))) ||
    zhVanishes.test(text) ||
    // “…，怎么删” and “…，好吗” after the wish do not take it back.
    (zhThenVanishes.test(text) && zhWishesAway.test(text) && !(zhAsksHow.test(text) && zhOnScreen.test(text)));
  // Giving everything up and vanishing is one thought. The split below would take it apart.
  const englishCrisis =
    vanishesEn(english) ||
    neverWakes.test(english) ||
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
export const inDistress = (input: string) => judge(input, true) === 'crisis' || soundsGrave(input);
function soundsGrave(input: string) {
  const text = withoutGaps(respelled(input.normalize('NFKC').toLowerCase())).replace(titles, '');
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
export const screening = { classifier: 'semantic-5', keywords: 'keyword-7', routes: 'route-2' };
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
  const text = simplified(input.normalize('NFKC'));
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
export function emotion(typed: string, previous: Vad, elapsed: number) {
  const input = simplified(typed);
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
export function continuesTopic(typed: string) {
  const input = simplified(typed);
  return !topicChange.test(input) && !celebrates(input) && continuation.test(input.trim());
}

// A strong first-person reaction can be a statement, too. Let the intent model
// tell whether it is venting instead of forcing the everyday-sharing habit.
const strongReaction =
  /(?:气|烦|急|愁|累|委屈)死我了|我(?:真的?|实在|简直|快|特别|太|非常)+(?:崩溃|生气|难受|难过|受不了)|\bi(?:['’]m| am| feel) (?:so |really |absolutely )?(?:furious|devastated|overwhelmed|fed up)\b/i;
export function everydaySharing(typed: string) {
  const input = simplified(typed);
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
    const input = simplified(turn.input);
    if (listenRequest.test(input)) return !invitesQuestion(input);
    if (!continuesListening(input)) return false;
  }
  return false;
}

const troubled: ReadonlySet<VoiceMood> = new Set(['sad', 'angry', 'fearful', 'disgusted']);

// The persisted VAD describes the companion. It must not override what the user needs this turn.
// `voice` is how a spoken message sounded (MOMO-US-021). It is a guess, so it only counts where the words do not say how
// the user feels, or say the same. “Angry” also comes back for a delighted or astonished voice, about one time in three,
// so without words to go by it neither comforts nor celebrates.
export function localReply(typed: string, mood: string, recent: readonly RecentInput[] = [], voice?: VoiceMood) {
  const input = simplified(typed);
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
  // A good mood carried over from earlier messages says nothing about this one, which may be the worst news of the year in
  // words no rule knows. Only a message that is glad itself, or sounds it, is met with cheer.
  let tone = mood === 'bright' && emotion(input, baseline, 0).tone !== 'bright' ? 'warm' : mood;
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
  if (!voice || !troubled.has(voice) || !wellSaid.test(simplified(draft))) return draft;
  const kept = draft
    .match(/[^。！？!?.]+[。！？!?.]*/gu)!
    .filter(piece => !wellSaid.test(simplified(piece)))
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
  // context counts as saved. `undeleted`: it asks to forget something, and nothing was deleted.
  memoryNote?: 'sensitive' | 'asked' | 'unkept' | 'unchanged' | 'undeleted';
  // It asks to forget something, and help was shown in this conversation within a day, or the words can be a goodbye.
  // Nobody is told how to delete things then.
  troubled?: boolean;
  // With `asked` and a question that names no topic: the facts it can be about, read back from the stored values.
  savedFacts?: SavedFact[];
  // The message may be a question about Momo that no rule recognised (MOMO-US-017). The model names one of these by its
  // number and the written answer is sent. The last one is for a question nobody wrote an answer to.
  productChoices?: readonly { title: string; answer: string }[];
  // Who can read this chat along, on a server (MOMO-US-503).
  watch?: Watch;
  // The day and time of this message where the user is, or that nobody knows it. For this request only.
  now?: string;
  // What stands before a message that came long after the ones above it: one for each of `history`, then one for `input`.
  // Apart from the texts, because the rules read those.
  gaps?: string[];
  persona: string;
  tone: string;
  input: string;
  context: string[];
  history?: { input: string; reply: string }[];
};
