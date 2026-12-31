import { expect, test } from 'vitest';
import { momoFace } from '../src/face.ts';
import { checkFace } from '../src/index.ts';

test('627.6 · 自带的角色包格式正确，圆屏装得下', () => {
  const pack = momoFace();
  expect(checkFace(pack).crc).toBeGreaterThan(0);
  expect(pack.length).toBeLessThan(200 * 1024);
});
