import { createHash } from 'node:crypto';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { expect, test } from 'vitest';
import * as wording from '../src/index.ts';

// MOMO-US-611: the page and the app say the same, in both languages.
const tables = Object.entries(wording).flatMap(([name, value]) =>
  name.endsWith('Copy') || name.endsWith('Wording') ? [[name, 'table' in value ? value.table : value] as const] : []
);
const shape = (value: unknown): unknown =>
  Array.isArray(value)
    ? 'list'
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, inner]) => [key, shape(inner)])
        )
      : typeof value;

test('每张文案表两种语言的内容项相同', () => {
  expect(tables.map(([name]) => name).sort()).toEqual([
    'accessCopy',
    'accountWording',
    'devicesCopy',
    'displayCopy',
    'feedbackCopy',
    'memoryCopy',
    'onboardingWording',
    'openingCopy',
    'pendingCopy',
    'peopleCopy',
    'protectionWording',
    'signupCopy',
    'uiWording',
    'watchCopy'
  ]);
  for (const [name, table] of tables) expect(shape(table['en']), name).toEqual(shape(table['zh-CN']));
});

test('服务器上的说法只换掉列出来的那几项', () => {
  const { uiWording, onServer } = wording;
  const changed = onServer(uiWording);
  expect(changed['zh-CN'].localAccount).toBe('账号');
  expect(changed['zh-CN'].send).toBe(uiWording.table['zh-CN'].send);
});

// MOMO-US-503: on a server somebody can read along or handles crises, so nothing there may say that nobody does.
test('服务器上的任何文案都不说没有人工值守', () => {
  const said = Object.entries(wording).flatMap(([name, value]) =>
    name.endsWith('Copy') || name.endsWith('Wording')
      ? [JSON.stringify('table' in value ? wording.onServer(value as wording.Wording<unknown>) : value)]
      : []
  );
  for (const text of said)
    expect(text).not.toMatch(/没有人(?:工)?值守|没有人专门处理|[Nn]obody is on duty|No human is monitoring/);
});

// MOMO-US-404, 503: everyone who agreed to an older notice is asked again, so the text and its version change together.
test('注册说明的文字变了，版本号也要跟着变', () => {
  const { signupCopy } = wording;
  const text = JSON.stringify([signupCopy['zh-CN'].notice, signupCopy.en.notice]);
  expect({ version: signupNoticeVersion, text: createHash('sha256').update(text).digest('hex') }).toEqual({
    version: '2027-01-01-2',
    text: 'ad8961cd413f4075c30beec0354987584a40a80c848081f8b4497e8bb64430a6'
  });
});

// MOMO-US-404: the debug switch can change after somebody agreed, and with it off staff can neither read nor reset.
test('注册说明不写死工作人员现在能不能看聊天，只说可能，再指到聊天页上那一行', () => {
  const said = (language: 'zh-CN' | 'en') => wording.signupCopy[language].notice.lines.join('\n');
  expect(said('zh-CN')).toMatch(/工作人员可能会查看你的聊天和记忆，也可能重置你的口令。现在能不能看，聊天页上会写明/);
  expect(said('zh-CN')).not.toMatch(/现在是调试期间|工作人员可以/);
  expect(said('en')).toMatch(/staff may view .* may reset your password\. The chat page says whether/);
  expect(said('en')).not.toMatch(/[Ss]taff can/);
});
