import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { accountCopy } from '../src/account-copy.ts';

// MOMO-US-014 AC1-AC4. The wording for an ended login, a limit and a forgotten password is the same in both languages.
const languages = ['zh-CN', 'en'] as const;
const strings = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values(value as object).flatMap(strings);

test('both languages carry the same fields, none empty, none with an unfilled placeholder', () => {
  const shape = (value: unknown): unknown =>
    typeof value === 'string'
      ? 'text'
      : Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, shape(v)]));
  expect(shape(accountCopy.en)).toEqual(shape(accountCopy['zh-CN']));
  expect(accountCopy.en.forgot.lines).toHaveLength(accountCopy['zh-CN'].forgot.lines.length);
  for (const language of languages)
    for (const text of strings(accountCopy[language])) {
      expect(text.trim().length).toBeGreaterThan(1);
      expect(text).not.toMatch(/\{\w+\}/);
    }
});

test('the forgotten-password text says it cannot be recovered and what happens to the data, and offers no reset', () => {
  expect(accountCopy['zh-CN'].forgot.lines.join('')).toMatch(/无法找回/);
  expect(accountCopy['zh-CN'].forgot.lines.join('')).toMatch(/数据.*保存|保留/);
  expect(accountCopy.en.forgot.lines.join(' ')).toMatch(/cannot be recovered/);
  expect(accountCopy.en.forgot.lines.join(' ')).toMatch(/data (stays|is kept)/i);
  // Nothing here may promise a way around the password until the product owner decides one.
  for (const language of languages) {
    const all = strings(accountCopy[language].forgot).join(' ');
    expect(all).not.toMatch(/邮件|短信|验证码|重置链接|email|e-mail|sms|reset link|verification code/i);
    // The password is only a login verifier. The text must not claim the data is sealed or unreadable to anyone else.
    expect(all).not.toMatch(/任何人都不能|没有人能|包括开发者|nobody can|including the developers/i);
  }
  expect(accountCopy['zh-CN'].forgot.lines.join('')).toMatch(/不是对话和记忆的加密密钥/);
  expect(accountCopy.en.forgot.lines.join(' ')).toMatch(/not the key that encrypts/);
});

test('the limit message does not say whether the account exists', () => {
  for (const language of languages)
    expect(accountCopy[language].limited).not.toMatch(/不存在|no such|not exist|unknown/i);
});

test('the password dialog asks for the current password and the new one twice, and says other logins end', async () => {
  // The page module reads the address once at import. Only the local chat has this dialog.
  vi.stubGlobal('window', { location: { pathname: '/local' } });
  const { PasswordPanel } = await import('../src/password-panel.tsx');
  for (const language of languages) {
    const html = renderToStaticMarkup(createElement(PasswordPanel, { language, expire: () => {}, close: () => {} }));
    expect(html.match(/type="password"/g)).toHaveLength(3);
    expect(html.match(/autoComplete="current-password"/g)).toHaveLength(1);
    expect(html.match(/autoComplete="new-password"/g)).toHaveLength(2);
    expect(html).toContain(accountCopy[language].password.intro);
  }
});
