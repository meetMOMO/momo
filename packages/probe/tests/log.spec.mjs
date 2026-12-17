import { afterEach, expect, test } from 'vitest';
import { captureLog, errorCode, logger } from '../dist/log.js';

let restore = () => {};
afterEach(() => restore());

test('each entry is one JSON line with time, level, event and the given fields', () => {
  const lines = [];
  restore = captureLog((level, line) => lines.push([level, line]));
  logger.warn('turn_interrupted', { turn: 't-1', attempts: 2, stats: { waiting: 3 } });
  expect(lines).toHaveLength(1);
  const [level, line] = lines[0];
  expect(level).toBe('warn');
  expect(line).not.toContain('\n');
  const entry = JSON.parse(line);
  expect(entry).toMatchObject({
    level: 'warn',
    event: 'turn_interrupted',
    turn: 't-1',
    attempts: 2,
    stats: { waiting: 3 }
  });
  expect(Number.isNaN(Date.parse(entry.ts))).toBe(false);
});

test('an error is described by class and code, never by its message', () => {
  const unique = Object.assign(new Error('duplicate key value (input)=(我住在苏州)'), { code: '23505' });
  expect(errorCode(unique)).toBe('Error:23505');
  expect(errorCode(new TypeError('secret prompt'))).toBe('TypeError');
  expect(errorCode(Object.assign(new Error('x'), { code: 'not a code!' }))).toBe('Error');
  expect(errorCode('text')).toBe('string');
});
