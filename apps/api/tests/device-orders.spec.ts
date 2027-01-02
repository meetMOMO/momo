import { describe, expect, test } from 'vitest';
import { noticeTexts } from '../src/voice/notices.js';
import { order } from '../src/voice/controls.js';

// MOMO-US-625: only a whole sentence that is an order changes the device.
describe('625.1 · 音量和亮度的固定说法', () => {
  test.each<[string, object]>([
    ['大声一点', { target: 'volume', by: 20 }],
    ['声音大一点。', { target: 'volume', by: 20 }],
    ['请把音量调高一点', { target: 'volume', by: 20 }],
    ['帮我调大声音', { target: 'volume', by: 20 }],
    ['小声点', { target: 'volume', by: -20 }],
    ['太吵了', { target: 'volume', by: -20 }],
    ['音量调到三成', { target: 'volume', to: 30 }],
    ['把声音调到50%', { target: 'volume', to: 50 }],
    ['音量调到百分之二十五', { target: 'volume', to: 25 }],
    ['声音调到最大', { target: 'volume', to: 100 }],
    ['turn it down', { target: 'volume', by: -20 }],
    ['Turn the volume up a bit, please.', { target: 'volume', by: 20 }],
    ['Set the volume to 40%', { target: 'volume', to: 40 }],
    ['屏幕暗一点', { target: 'brightness', by: -20 }],
    ['把屏幕调亮一点', { target: 'brightness', by: 20 }],
    ['亮度调到一半', { target: 'brightness', to: 50 }],
    ['make it brighter', { target: 'brightness', by: 20 }],
    ['聲音大一點', { target: 'volume', by: 20 }],
    ['請把屏幕調暗一點', { target: 'brightness', by: -20 }],
    ['音量調到兩成', { target: 'volume', to: 20 }]
  ])('%s', (text, wanted) => expect(order(text)).toEqual(wanted));
  test.each(['拍张照', '重启', '开灯', '拍張照', '關燈', 'Take a photo'])('做不了：%s', text =>
    expect(order(text)).toBe('unsupported')
  );
  test.each([
    '声音大一点我会害怕',
    '今天音乐会的声音好大',
    '他说话太大声了我很难受',
    '你能大声说出你的想法吗',
    '我想拍照',
    '音量调到五百',
    '我不想活了',
    'I had to turn down the job',
    '心里暗暗的'
  ])('是聊天：%s', text => expect(order(text)).toBeUndefined());
});

describe('623 · 固定提示', () => {
  const line = { region: 'CN', phone: '010-1234' };
  test('有号码的念两遍，屏幕上的文字不变', () => {
    const texts = noticeTexts('CN', line);
    for (const id of ['crisis', 'other', 'fault', 'faultBlocked', 'faultBudget', 'agree'])
      for (const language of ['zh-CN', 'en']) {
        const { text, spoken } = texts.find(entry => entry.id === id && entry.language === language)!;
        expect(text).toContain('010-1234');
        expect(spoken.startsWith(text)).toBe(true);
        expect(spoken.slice(text.length)).toContain('0 1 0 1 2 3 4');
      }
  });
  test('没有核对过的号码就不念号码，换了号码要重新录', () => {
    expect(noticeTexts('CN').every(({ text, spoken }) => text === spoken)).toBe(true);
    const files = (phone: string) => new Set(noticeTexts('CN', { region: 'CN', phone }).map(({ file }) => file));
    const [before, after] = [files('010-1234'), files('010-1235')];
    expect([...after].filter(file => !before.has(file))).toHaveLength(12);
  });
});
