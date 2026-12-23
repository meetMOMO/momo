import { expect, test } from 'vitest';
import { faultNotice, otherSupport, support, type SupportLine } from '../dist/index.js';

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
