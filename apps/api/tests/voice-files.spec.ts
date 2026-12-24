import { expect, test } from 'vitest';
import { sampleFile } from '../dist/chat/voice-files.js';

// MOMO-US-411: file names that work on Linux, a Mac and Windows, and never lead out of the folder.
test('411.3 · 文件名写着音色名和编号，不分大小写也不重名，跑不出目录', () => {
  const file = (name: string, id: string) => sampleFile('/samples', 'minimax/speech-2.8-hd/wav-24k-v1', name, id);
  const place = '/samples/minimax/speech-2.8-hd/wav-24k-v1';
  expect(file('温暖闺蜜', 'Chinese (Mandarin)_Warm_Bestie')).toBe(
    `${place}/温暖闺蜜 - Chinese (Mandarin)_Warm_Bestie.wav`
  );
  expect(file('萌萌女童', 'lovely_girl').toLowerCase()).not.toBe(file('Lovely Girl', 'Lovely_Girl').toLowerCase());
  expect(file('..', '../../etc/x:y%')).toBe(`${place}/.. - ..%2f..%2fetc%2fx%3ay%25.wav`);
});
