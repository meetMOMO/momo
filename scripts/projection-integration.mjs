import { test } from 'node:test';
import { postgresLab } from './postgres-lab.mjs';
import { projectionDrill } from '../apps/api/tests/projection.local.ts';
import { projectionStores } from '../apps/eval/tests/projection-store.ts';

test('108 · 临时数据库和独立 SDK 目录', t =>
  postgresLab('108', lab =>
    t.test('单项遗忘、全删、快照恢复及跨账号隔离', async trial => {
      const source = await projectionDrill(trial, lab);
      await projectionStores(source);
    })
  ));
