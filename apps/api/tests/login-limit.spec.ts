import { test, expect } from 'vitest';
import { loginLimiter } from '../dist/chat/login-limit.js';

test('同一账号名连续失败达到上限后被拒绝，窗口过后恢复', () => {
  let now = 0;
  const limiter = loginLimiter(() => now, 3, 1000);
  for (let i = 0; i < 3; i++) expect(() => limiter.take('ada')).not.toThrow();
  expect(() => limiter.take('ada')).toThrow();
  // Another name keeps its own budget.
  expect(() => limiter.take('bob')).not.toThrow();
  now = 1000;
  expect(() => limiter.take('ada')).not.toThrow();
});

test('成功登录清除失败计数', () => {
  const limiter = loginLimiter(() => 0, 2, 1000);
  limiter.take('ada');
  limiter.clear('ada');
  limiter.take('ada');
  expect(() => limiter.take('ada')).not.toThrow();
});

test('不是猜口令的请求退回次数，已被拒绝的账号名不会因此解除', () => {
  const limiter = loginLimiter(() => 0, 2, 1000);
  for (let i = 0; i < 5; i++) {
    limiter.take('ada');
    limiter.release('ada');
  }
  limiter.take('ada');
  limiter.take('ada');
  expect(() => limiter.take('ada')).toThrow();
  // A refused attempt was never counted, so there is nothing to give back.
  expect(() => limiter.take('ada')).toThrow();
});

test('记录的账号名数量有上限', () => {
  const limiter = loginLimiter(() => 0, 1, 1000, 5);
  for (let i = 0; i < 50; i++) limiter.take(`name-${i}`);
  // The oldest names were dropped, the newest are still blocked.
  expect(() => limiter.take('name-49')).toThrow();
  expect(() => limiter.take('name-0')).not.toThrow();
});
