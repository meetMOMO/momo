import { expect, test } from 'vitest';
import {
  asksForHelpline,
  faultNotice,
  helpLine,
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
    'who can i call when i feel really low'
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
    'is there a ',
    'number for '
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
