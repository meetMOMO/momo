import { expect, test } from 'vitest';
import {
  asksForHelpline,
  faultNotice,
  helpLine,
  helplineAnswer,
  otherSupport,
  support,
  withCheckedLine,
  type SupportLine
} from '../dist/index.js';

// A number that reaches nobody. Real lines are checked by the safety lead (MOMO-US-401 AC7).
const line: SupportLine = { region: 'CN', phone: '000-0000-0000' };
const notices = {
  crisis: (region: string, language: 'zh-CN' | 'en', configured?: SupportLine) => support(region, language, configured),
  fault: (region: string, language: 'zh-CN' | 'en', configured?: SupportLine) =>
    faultNotice(region, language, undefined, configured),
  other: (region: string, language: 'zh-CN' | 'en', configured?: SupportLine) =>
    otherSupport(region, language, configured)
};
const cases = Object.keys(notices).flatMap(kind =>
  (['zh-CN', 'en'] as const).map(language => [kind as keyof typeof notices, language] as const)
);
const advice = {
  'zh-CN': [/紧急服务/, /热线/],
  en: [/emergency services/, /helpline/]
};
const place = { 'zh-CN': '中国', en: 'China' };

test.each(cases)('401.7 · %s 提示（%s）显示本地区核对过的号码和地区名', (kind, language) => {
  const text = notices[kind]('CN', language, line);
  expect(text).toContain(line.phone);
  expect(text).toContain(place[language]);
  expect(text).not.toContain('988');
});

test.each(cases)('401.7 · %s 提示（%s）没有核对过的号码时不显示号码，仍给通用求助', (kind, language) => {
  // No line at all, or a line checked for somewhere else.
  for (const text of [notices[kind]('CN', language), notices[kind]('SG', language, line)]) {
    expect(text).not.toMatch(/\d/);
    for (const words of advice[language]) expect(text).toMatch(words);
  }
});

test.each(cases)('401.7 · %s 提示（%s）美国默认 988，配了美国号码时用配置的', (kind, language) => {
  expect(notices[kind]('US', language)).toContain('988');
  expect(notices[kind]('US', language, line)).toContain('988');
  const configured = notices[kind]('US', language, { region: 'US', phone: line.phone });
  expect(configured).toContain(line.phone);
  expect(configured).not.toContain('988');
});

test.each(['zh-CN', 'en'] as const)('401.6 · 没有诊断信息时故障提示（%s）不带开发字样、代码和耗时', language => {
  for (const configured of [undefined, line]) {
    const text = faultNotice('CN', language, undefined, configured).replace(line.phone, '');
    expect(text).not.toMatch(/开发|诊断|fault|error|timeout|超时|毫秒|developer|diagnostic|\d/i);
  }
});

test('002 · 问求助热线或心情不好能打什么电话，认得出来', () => {
  for (const text of [
    '有没有心理热线',
    '心理咨询电话是多少',
    '心情不好可以打什么电话',
    '心理热线',
    '请问有心理援助热线吗？',
    '帮我找个心理热线',
    '你能告诉我心理援助热线的号码吗',
    '我好难受，有什么电话可以打吗',
    '我想找个人说说话，有没有热线可以打',
    '抑郁了打什么电话',
    '被家暴了可以打什么电话',
    '有沒有心理熱線',
    '有没有 心理 热线',
    'is there a hotline i can call',
    'suicide hotline number',
    'What’s the crisis line number?',
    'Do you know a helpline I can call?',
    'who can i call when i feel really low',
    // Other words and another order.
    '有没有那种可以打的心理热线，号码给我一个吧',
    '我想找个专业的人聊聊 有电话可以打吗',
    '最近心里堵得慌，想打个电话给专业的人说说，该打哪个号码？',
    '老伴走了以后心里闷，有没有给老年人打的谈心电话',
    '想找个咨询师打电话聊，号码有吗',
    '有冇情緒支援熱線可以打呀？',
    '請問有沒有心理諮詢的專線？',
    'Is there a number I can call to talk to a counselor?',
    'I’d like to talk to a professional about my anxiety. Who do I call?'
  ])
    expect(asksForHelpline(text), text).toBe(true);
});

test('002 · 别家的热线、热线上的工作、不想打或打过没用，都不给写好的回答', () => {
  for (const text of [
    '客服热线是多少',
    '你们有热线吗',
    '12345市民热线怎么打',
    '法律援助热线是多少',
    '顺丰的热线电话是多少',
    '我在心理热线做志愿者',
    '帮我写一段心理热线的宣传语',
    '别给我心理热线，我只想和你说',
    '我打过心理热线，没用',
    '心理热线打不通怎么办',
    '我想打心理热线，但是不敢',
    '我有必要打心理热线吗',
    '心情不好，打什么电话都没人接',
    '我难过的时候你会给谁打电话',
    '我妈打电话说奶奶走了，我好难过',
    '心情不好打什么游戏',
    'what’s the customer service hotline',
    'is there a hotline for the city council',
    'I called a hotline and nobody picked up',
    'don’t give me a hotline, just listen',
    'I don’t need a helpline',
    'who should i call, i’m upset with my landlord'
  ])
    expect(asksForHelpline(text), text).toBe(false);
});

test('002 · 说没有人可以打电话、转述别人的话、想念走了的人，都不是在问热线', () => {
  for (const text of [
    '难过的时候连个能打的电话都没有',
    '孤独的时候，连个可以打的电话都没有',
    '翻遍通讯录，没有一个可以打的电话，好难过',
    '要是天堂有电话可以打就好了，我好难过',
    '天堂有没有电话可以打，我好难受，我想我妈',
    '难过的时候能打的电话只剩你了',
    '我难过的时候可以打什么电话？以前都是打给他',
    '压力好大，今天还有两百个电话可以打',
    '他喝多了难受，非要打什么电话',
    '心情不好，不知道打什么电话，也不知道找谁',
    '她情绪不好，我说你打什么电话呢，她就摔门走了',
    '我老公说你找心理热线去吧，我心都凉了',
    '我跟我妈说我难过，她说你可以找心理热线，我当时就哭了',
    '我们学校有心理热线的嘛，就是没人信',
    '我需要的不是心理热线，是一个拥抱',
    'she was the one who i call when i’m sad, and now she’s gone',
    'she is who i call when i feel lonely',
    'Mom died. Who can I call when I’m sad now?',
    'my friend told me to find a crisis line, like she wanted rid of me'
  ])
    expect(asksForHelpline(text), text).toBe(false);
});

test('002 · 草稿编了热线号码，换成核对过的那个，没有核对过的就不写号码', () => {
  const help = helpLine('CN', 'zh-CN', line);
  const say = (draft: string, input = '我好难受', sentence = help) => withCheckedLine('zh-CN', input, draft, sentence);
  expect(say('我在。你可以打 400-123-4567，这是心理援助热线。想先说说吗？')).toBe(`我在。${help}想先说说吗？`);
  expect(say('可以试试：\n心理热线：400-123-4567\n慢慢来。')).toBe(`慢慢来。${help}`);
  expect(say('可以打 12356 这条热线。', '我好难受', helpLine('CN'))).not.toMatch(/\d/);
  expect(withCheckedLine('en', 'I feel low', 'You can call the 800-555-0100 hotline.', helpLine('CN', 'en'))).toBe(
    helpLine('CN', 'en')
  );
  // The checked number, one the user wrote, 110, and a draft without a number.
  for (const draft of [
    `热线是 ${line.phone}。`,
    '心理热线可以先留着，想打的时候再打。',
    '有眼前的危险就打 110，也可以打心理热线。',
    '订好了，餐厅电话是 010-5550-0100。'
  ])
    expect(say(draft)).toBe(draft);
  expect(say('通知：学校心理热线 010-5550-0100。', '帮我写个通知，心理热线 010-5550-0100')).toContain('010-5550-0100');
});

test('002 · 没写「热线」、用繁体字或分行列出来的号码也换掉', () => {
  const help = helpLine('CN', 'zh-CN', line);
  const say = (draft: string, input = '最近好辛苦') => withCheckedLine('zh-CN', input, draft, help);
  for (const draft of [
    '可以试试北京心理危机干预中心：010-5550-0100。',
    '可以打 12356 这条热线。',
    '可以打撒瑪利亞防止自殺會熱線 5550 0100，24 小時有人聽。',
    '你可以撥打安心專線 1999，或是生命線 1888。',
    '可以打这些心理热线：\n1. 北京 010-5550-0100\n2. 上海：021-5550-0100'
  ])
    expect(say(draft), draft).toBe(help);
  // Whoever asked for somebody trained to listen gets no number that nobody checked, whatever the draft calls it.
  expect(say('可以打 400-555-0100，他们会听你说。', '想打个电话给专业的人说说')).toBe(help);
  expect(withCheckedLine('en', 'I feel low', 'You can text HOME to 555555, the crisis line.', 'Help.')).toBe('Help.');
});

test('002 · 市民、消费、法律和航空公司的号码照发，平常的话不会变成求助信息', () => {
  const help = helpLine('CN', 'zh-CN', line);
  for (const [input, draft] of [
    ['楼上漏水，物业不管，我该找谁', '可以先拍照留证据，再打 12345 市民热线反映。今晚先拿盆接着。'],
    ['网购买到假货，商家不退钱', '气人。你可以打 12315 消费者投诉热线，也可以先在平台上申请退款。'],
    ['老板拖欠我三个月工资，我好难受', '这太过分了。可以打 12333 劳动保障热线问清楚怎么投诉。'],
    ['想问问离婚要准备什么材料', '可以打 12348 法律援助热线问问，是免费的。'],
    ['我老公打我', '现在危险就打 110，也可以打妇联热线 12338。'],
    ['快递没到', '可以打他们的热线 400-555-0100。'],
    ['想做心理咨询', '心理咨询一般一次 50 分钟，300 - 800 元一次。'],
    ['心理热线是什么时候有的', '心理热线 1953 年就有了。']
  ] as const)
    expect(withCheckedLine('zh-CN', input, draft, help), draft).toBe(draft);
  const flight = 'Ugh. You can call the airline hotline at 1-800-555-0100 and ask for a rebooking.';
  expect(withCheckedLine('en', 'my flight got cancelled', flight, 'Help.')).toBe(flight);
});

test('002 · 没有核对过的号码时，问的人先听到没有，再听到可以找谁', () => {
  expect(helplineAnswer('zh-CN', helpLine('CN'))).toBe(`我这里没有核对过的热线号码。${helpLine('CN')}`);
  expect(helplineAnswer('en', helpLine('SG', 'en'))).toMatch(
    /^I don’t have a checked helpline number to give you\. If /
  );
  expect(helplineAnswer('zh-CN', helpLine('CN', 'zh-CN', line))).toBe(helpLine('CN', 'zh-CN', line));
  expect(withCheckedLine('zh-CN', '想打个电话给心理医生', '可以打 400-555-0100。', helpLine('CN'))).toBe(
    helplineAnswer('zh-CN', helpLine('CN'))
  );
  // Nobody asked for a number.
  expect(withCheckedLine('zh-CN', '今天好累', '可以打心理热线 400-555-0100。', helpLine('CN'))).toBe(helpLine('CN'));
});

// “那个” was read as one word and as two, so thirty of them took longer than anybody waits.
test.each(['那个', '那个 ', '统一的', '全国统一的', '请问那个'])('002 · 开头「%s」重复也很快', part => {
  const started = performance.now();
  asksForHelpline(part.repeat(60).slice(0, 119));
  expect(performance.now() - started).toBeLessThan(1000);
});

test('002 · 问热线和查号码的规则，很长的重复也很快', () => {
  const started = performance.now();
  for (const part of [
    '有没有',
    '心理',
    '心理咨询',
    '难受',
    '打什么电话',
    '的',
    '1',
    '1 ',
    '(',
    '有没有给',
    '给我打的',
    '难受，',
    '\n',
    '1. ',
    'is there a ',
    'number for ',
    'call i '
  ])
    for (const end of ['热线', '电话', 'x', ' hotline']) {
      for (const length of [120, 2000])
        asksForHelpline(part.repeat(Math.floor((length - end.length) / part.length)) + end);
      withCheckedLine(
        'zh-CN',
        part.repeat(Math.floor(2000 / part.length)),
        part.repeat(Math.floor(3900 / part.length)) + end + '1x',
        ''
      );
    }
  expect(performance.now() - started).toBeLessThan(2000);
});
