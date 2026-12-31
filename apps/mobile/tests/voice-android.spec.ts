import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// MOMO-US-612: the Kotlin is compiled on GitHub only and nothing runs it, so this reads it.
const source = readFileSync(
  new URL('../modules/voice/android/src/main/java/com/meetmomo/voice/Call.kt', import.meta.url),
  'utf8'
);
const body = (name: string) =>
  new RegExp(`private fun ${name}\\([^)]*\\) \\{\\n([\\s\\S]*?)\\n  \\}\\n`).exec(source)![1]!;

test('612.6 · 安卓 10 和 11：暂停和挂断都放开蓝牙耳机和外放；一次通话只接一次耳机，不然放一次放不开', () => {
  // Pausing and hanging up both close the sound.
  for (const name of ['pause', 'stop']) expect(source).toMatch(new RegExp(`fun ${name}\\(\\) \\{[^}]*\\bclose\\(\\)`));
  expect(body('close')).toMatch(/SDK_INT < Build\.VERSION_CODES\.S\) \{\s*link\(false\)[^}]*isSpeakerphoneOn = false/);
  // The system counts the requests, so nothing but `link` makes one, and only when something changes.
  expect(body('link')).toMatch(/^ +if \(on == linked\) return\n +linked = on\n/);
  for (const name of ['startBluetoothSco', 'stopBluetoothSco']) {
    expect(source.match(new RegExp(`${name}\\(`, 'g'))).toHaveLength(1);
    expect(body('link')).toContain(`audio.${name}()`);
  }
});
