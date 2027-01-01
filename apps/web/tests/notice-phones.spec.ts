import { expect, test } from 'vitest';
import { faultNotice, helpLine, minorNotice, otherSupport, support } from '@meetmomo/momo-core';
import { phoneParts } from '@meetmomo/momo-wording';

// The real words of every notice that names a number to call, not a sentence made up for the rule. The page and the phone
// app read them with the same rule.
test('002、611.4 · 每一种求助说明里的号码都能点，别的数字不会变成电话，文字一个不少', () => {
  const configured = { CN: '12356', US: '1-800-555-0199' };
  for (const region of ['CN', 'US'] as const)
    for (const language of ['zh-CN', 'en'] as const)
      for (const line of [undefined, { region, phone: configured[region] }]) {
        const texts = [support, otherSupport, helpLine].map(notice => notice(region, language, line));
        for (const stop of ['account', 'room', 'local'] as const) texts.push(minorNotice(stop, region, language, line));
        for (const fault of [undefined, 'blocked', 'budget'] as const)
          texts.push(faultNotice(region, language, undefined, line, fault));
        // What the developer mode adds has numbers of its own.
        for (const [timeoutMs, elapsedMs] of [
          [12_000, 12_003],
          [800, 1_234_567],
          [120_000, 110_120]
        ])
          texts.push(faultNotice(region, language, { fault: 'timeout', timeoutMs, elapsedMs }, line));
        const phone = line?.phone ?? (region === 'US' ? '988' : undefined);
        for (const text of texts) {
          const parts = phoneParts(text);
          expect(
            parts.flatMap(part => (part.phone ? [part.text] : [])),
            text
          ).toEqual(phone ? [phone] : []);
          expect(parts.map(part => part.text).join('')).toBe(text);
        }
      }
});
