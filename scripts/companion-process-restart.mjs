// 010 AC2. Keep a stopped, port-free stack for one real calendar boundary only on explicit start.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { localModel } from '../apps/eval/tests/letta-loopback.ts';
import { root } from './workspace.mjs';

const folder = join(root, '.review-kits');
const record = join(folder, '010-restart.json');
const model = 'qwen3:8b';
const digest = '500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41';
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
const date = () => calendar.format(new Date());
const wait = ['--wait', '--wait-timeout', '70'];
const checkModel = async () => assert.equal((await localModel(model)).digest, digest, '本机模型与验收版本不符');

function checkResult(result, phase, day) {
  assert.deepEqual(result, {
    phase,
    date: day,
    turns: { initial: 11, restart: 12, next: 13 }[phase],
    originalSource: 1,
    sameColor: true
  });
}

export function checkBatch(batch, command, today) {
  assert.ok(['start', 'next', 'discard'].includes(command));
  assert.match(batch.name, /^momo-010-color-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.match(batch.image, /^sha256:[0-9a-f]{64}$/);
  assert.match(batch.day, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(batch.day).toISOString().slice(0, 10), batch.day);
  if (command === 'next') {
    assert.equal(batch.digest, digest, '需使用首日的本机模型');
    assert.ok(Date.parse(today) - Date.parse(batch.day) === 86400000, '仅允许在首日的下一个上海自然日续跑');
    checkResult(batch.initial, 'initial', batch.day);
    checkResult(batch.restart, 'restart', batch.day);
    checkRestart({ ...batch.snapshot, started: batch.firstStart }, batch.snapshot, batch.day);
  }
}

function docker(args, image) {
  return execFileSync('docker', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, MOMO_COLOR_BUILD: image },
    timeout: 600000
  }).trim();
}

function stack({ name, image, day }) {
  const compose = (...args) =>
    docker(
      ['compose', '--progress', 'quiet', '-p', name, '-f', 'compose.yaml', '-f', 'compose.companion.yaml', ...args],
      image
    );
  const snapshot = () => {
    const api = compose('ps', '-aq', 'api');
    const database = compose('ps', '-aq', 'postgres');
    assert.ok(api && database, '找不到原服务，禁止新建替代批次');
    const [build, started] = docker(['inspect', '-f', '{{.Image}} {{.State.StartedAt}}', api]).split(' ');
    assert.equal(build, image);
    const volume = docker([
      'inspect',
      '-f',
      '{{range .Mounts}}{{if eq .Type "volume"}}{{.Name}}{{end}}{{end}}',
      database
    ]);
    assert.equal(volume, name + '_postgres');
    const created = docker(['volume', 'inspect', '-f', '{{.CreatedAt}}', volume]);
    return { api, database, created, started };
  };
  async function collect(phase) {
    const result = JSON.parse(
      compose('exec', '-T', 'api', 'node', 'apps/api/tests/companion-restart.ts', phase, day, digest)
    );
    checkResult(result, phase, date());
    await checkModel();
    return result;
  }
  return { compose, snapshot, collect };
}

export function checkRestart(before, after, expectedDay) {
  const { started, ...previous } = before;
  const { started: current, ...actual } = after;
  assert.deepEqual(actual, previous, '原容器或数据卷已更换');
  assert.ok(Date.parse(current) > Date.parse(started), '未确认进程重启');
  assert.equal(calendar.format(new Date(current)), expectedDay, 'API 启动日期不符');
}

export function checkStack(saved, current, command) {
  // A failed next-day attempt may already have restarted the process. It must still be possible to discard it.
  assert.deepEqual(
    current,
    command === 'discard' ? { ...saved, started: current.started } : saved,
    '原项目在停机后发生变化'
  );
}

async function start(retain) {
  if (retain && existsSync(record)) throw Error('已有首日记录，请先核对原批次');
  await checkModel();
  // Build a fresh untagged image. Never rely on or replace the daily development tag.
  const image = docker(['build', '--quiet', '.']);
  const batch = { name: 'momo-010-color-' + randomUUID(), image, digest, day: date() };
  checkBatch(batch, 'start');
  const { compose, snapshot, collect } = stack(batch);
  let saved = false;
  try {
    compose('up', '-d', '--no-build', ...wait, 'api', 'worker');
    const before = snapshot();
    const initial = await collect('initial');
    compose('stop', 'api');
    compose('start', ...wait, 'api');
    const after = snapshot();
    checkRestart(before, after, batch.day);
    const restart = await collect('restart');
    if (retain) {
      compose('stop');
      assert.equal(compose('ps', '-q'), '');
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        record,
        JSON.stringify({ ...batch, firstStart: before.started, snapshot: after, initial, restart }, null, 2) + '\n',
        {
          flag: 'wx',
          mode: 0o600
        }
      );
      saved = true;
    }
    return { image, model, digest, initial, restart, retained: saved, nextDayVerified: false };
  } finally {
    if (!saved) compose('down', '-v');
  }
}

async function resume(command) {
  if (!existsSync(record)) throw Error('没有可续跑的首日记录');
  const batch = JSON.parse(readFileSync(record, 'utf8'));
  checkBatch(batch, command, date());
  const { compose, snapshot, collect } = stack(batch);
  const before = snapshot();
  checkStack(batch.snapshot, before, command);
  let next;
  if (command === 'next') {
    assert.equal(compose('ps', '-q'), '', '项目仍在运行');
    await checkModel();
    try {
      // Only start existing containers. A missing database must never become a new, empty run.
      compose('start', ...wait, 'postgres', 'mock', 'api', 'worker');
      checkRestart(before, snapshot(), date());
      next = await collect('next');
    } catch (error) {
      compose('stop');
      throw error;
    }
  }
  compose('down', '-v');
  unlinkSync(record);
  return next
    ? { image: batch.image, model, digest, initial: batch.initial, restart: batch.restart, next, nextDayVerified: true }
    : { discarded: true };
}

if (import.meta.main) {
  const [command = 'run', extra] = process.argv.slice(2);
  assert.ok(
    extra === undefined && ['run', 'start', 'next', 'discard'].includes(command),
    'node scripts/companion-process-restart.mjs [run|start|next|discard]'
  );
  const result = command === 'run' || command === 'start' ? await start(command === 'start') : await resume(command);
  console.log(JSON.stringify(result));
}
