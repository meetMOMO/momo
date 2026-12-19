import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postgresLab } from './postgres-lab.mjs';
import { evaluateTemporal } from '../apps/api/tests/temporal-evaluation.ts';

const args = process.argv.slice(2);
assert.ok(
  !args.length ||
    (args.length === 2 && args[0] === '--replay' && /^B(?:0[0-9]{2}|100)$/.test(args[1]) && args[1] !== 'B000'),
  'pnpm eval:temporal [--replay B001…B100]'
);
const replay = args[1];
test(replay ? '105.7 · 单题诊断 ' + replay : '105.7 · 独立时间题，隔离数据库和固定本机模型', t =>
  postgresLab('105', ({ address }) => evaluateTemporal(t, address, replay))
);
