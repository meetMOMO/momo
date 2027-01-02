import { expect, test } from 'vitest';
import { feedbackCategories, feedbackNoteLimit, redactNote, redactionVersion } from '../dist/index.js';

// MOMO-US-012 · the redaction that stands between a user's note and any reuse of it. Every input is synthetic.
test('AC3 · 类别与说明上限与契约一致，脱敏带版本号', () => {
  expect(feedbackCategories).toEqual(['wrong_memory', 'inappropriate', 'too_forward', 'wrong_tone']);
  expect(feedbackNoteLimit).toBe(500);
  expect(redactNote('没什么').version).toBe(redactionVersion);
});

test('AC3 · 能识别的标识符被替换，其余文字原样保留', () => {
  const cases: [string, string, number][] = [
    ['发到 zhang.san+test@example.com 吧', '发到 [邮箱] 吧', 1],
    ['看 https://example.com/a?b=1 这个', '看 [链接] 这个', 1],
    ['联系 www.example.org/x', '联系 [链接]', 1],
    ['加我 @someone_01 好吗', '加我 [账号] 好吗', 1],
    ['我的手机 13800138000 别记', '我的手机 [号码] 别记', 1],
    ['电话 +86 138-0013-8000', '电话 [号码]', 1],
    ['卡号 6222 0212 3456 7890', '卡号 [号码]', 1],
    ['身份证 110101199003071234 在这', '身份证 [证件号] 在这', 1],
    ['身份证 11010119900307123X', '身份证 [证件号]', 1],
    ['地址：人民路12号', '地址：[地址]', 1],
    ['人民路12号3栋402室', '[地址]', 1],
    ['密码是 abc12345 记住', '[口令] 记住', 1],
    ['password: Hunter22!', '[口令]', 1],
    ['我叫李雷，别再这样叫我', '[名字]，别再这样叫我', 1],
    ['my name is John Smith', '[名字]', 1],
    ['key sk_abcdefghijklmnopqrstuvwx1234 leaked', 'key [密钥] leaked', 1],
    // In traditional characters as well, and what is left keeps them.
    ['它說我的密碼是 abc12345，記錯了', '它說我的[口令]，記錯了', 1],
    ['我的名字是陳小雨，住建國路12號3樓', '[名字]，[地址]', 2],
    ['我嘅密碼係 abc12345', '我嘅[口令]', 1],
    ['驗證碼係 482913', '[口令]', 1]
  ];
  for (const [input, output, count] of cases) {
    const result = redactNote(input);
    expect(result.text, input).toBe(output);
    expect(result.count, input).toBe(count);
  }
});

test('AC3 · 没有标识符的说明不变，只把全角字母数字转半角并去首尾空白', () => {
  expect(redactNote('  它把我的猫记成了狗，语气也太冷了  ')).toEqual({
    text: '它把我的猫记成了狗，语气也太冷了',
    count: 0,
    version: redactionVersion
  });
  expect(redactNote('７点提醒我').text).toBe('7点提醒我');
  // A short number is not an identifier.
  expect(redactNote('我记错了 3 次，一共 120 块').count).toBe(0);
});

test('AC3 · 同一输入同一输出，且多处标识符各算一次', () => {
  const note = '邮箱 a@b.co 手机 13900139000';
  expect(redactNote(note)).toEqual(redactNote(note));
  expect(redactNote(note).count).toBe(2);
});

test('AC3 · 已知的盲区：人名、单位、不带门牌的地名不会被抹掉（脱敏不等于匿名）', () => {
  const note = '我同事王芳在阿里巴巴上班，住在杭州';
  expect(redactNote(note).text).toBe(note);
});
