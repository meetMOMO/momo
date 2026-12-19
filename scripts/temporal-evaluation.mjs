import { test } from 'node:test';
import { postgresLab } from './postgres-lab.mjs';
import { evaluateTemporal } from '../apps/api/tests/temporal-evaluation.ts';

test('105.7 · 独立时间题，隔离数据库和固定本机模型', t =>
  postgresLab('105', ({ address }) => evaluateTemporal(t, address)));
