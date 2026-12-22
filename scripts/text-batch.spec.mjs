import assert from 'node:assert/strict';
import test from 'node:test';
import { mismatches, switches } from './text-batch.mjs';

const env = values =>
  Object.entries(values)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');

test('210 · 文本批次的开关全部关闭才算合格，未设置和留空的可选模型等价', () => {
  assert.deepEqual(mismatches('api', env(switches.api)), []);
  assert.deepEqual(mismatches('worker', ''), []);
  assert.deepEqual(mismatches('api', env({ ...switches.api, MOMO_UNDERSTAND_TRIAL: 'false' })), []);
});

test('210 · 本机 .env 常见的收音、朗读和试验模型都会被指出，缺少的必填开关也不算关闭', () => {
  const developer = {
    ...switches.api,
    MOMO_LOCAL_INPUT: 'mlx',
    MOMO_LOCAL_SPEECH: '1.7b',
    MOMO_UNDERSTAND_TRIAL: 'true'
  };
  assert.deepEqual(mismatches('api', env(developer)), [
    'MOMO_LOCAL_INPUT',
    'MOMO_LOCAL_SPEECH',
    'MOMO_UNDERSTAND_TRIAL'
  ]);
  assert.deepEqual(mismatches('worker', 'MOMO_EXTRACT_MODEL=qwen3:8b'), ['MOMO_EXTRACT_MODEL']);
  assert.deepEqual(mismatches('api', ''), ['MOMO_GREETING', 'MOMO_SPEECH', 'MOMO_LOCAL_INPUT', 'MOMO_LOCAL_SPEECH']);
});
