import { test, expect } from 'vitest';
import { loginLimiter } from '../dist/chat/login-limit.js';

test('同一账号名连续失败达到上限后被拒绝，窗口过后恢复', () => {
  let now = 0;
  const limiter = loginLimiter(() => now, 3, 1000);
  for (let i = 0; i < 3; i++) {
    expect(() => limiter.check('ada')).not.toThrow();
    limiter.fail('ada');
  }
  expect(() => limiter.check('ada')).toThrow();
  // Another name keeps its own budget.
  expect(() => limiter.check('bob')).not.toThrow();
  now = 1000;
  expect(() => limiter.check('ada')).not.toThrow();
});

test('成功登录清除失败计数', () => {
  const limiter = loginLimiter(() => 0, 2, 1000);
  limiter.fail('ada');
  limiter.clear('ada');
  limiter.fail('ada');
  expect(() => limiter.check('ada')).not.toThrow();
});

test('记录的账号名数量有上限', () => {
  const limiter = loginLimiter(() => 0, 1, 1000, 5);
  for (let i = 0; i < 50; i++) limiter.fail(`name-${i}`);
  // The oldest names were dropped, the newest are still blocked.
  expect(() => limiter.check('name-0')).not.toThrow();
  expect(() => limiter.check('name-49')).toThrow();
});
