import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { intentLabels, reviewReasons } from '@meetmomo/momo-core';
import * as copy from '../src/copy';

const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const schema = read('packages/database/src/conversation-schema.ts');
// The values the database itself allows for one column.
const allowed = (check: string) =>
  [...new RegExp(`'${check}',\\s*sql\`[^(]*in \\(([^)]*)\\)`).exec(schema)![1].matchAll(/'([^']+)'/g)].map(m => m[1]);

test('501.9 · 数据库会写进操作记录的每个动作都有中文名', () => {
  const sql = ['0018_invited_signup', '0019_admin_console', '0026_regional_providers']
    .map(name => read(`packages/database/drizzle/${name}.sql`))
    .concat(read('deploy/server/momo.sh'));
  const written = new Set(
    sql.flatMap(text => [
      ...[...text.matchAll(/admin\.(?:note\(who|command\(),?'(\w+)'/g)].map(m => m[1]),
      ...[...text.matchAll(/THEN '(\w+_\w+)' ELSE '(\w+_\w+)'/g)].flatMap(m => [m[1], m[2]]),
      ...[...text.matchAll(/'((?:invitation|login)_\w+)'/g)].map(m => m[1])
    ])
  );
  expect(written.size).toBeGreaterThan(15);
  expect(written).toContain('app_minimum');
  for (const action of written) {
    if (action === 'login_failed' || !/^login_/.test(action)) expect(copy.actions, action).toHaveProperty(action);
  }
});

test('512.9 · 改供应商被拒绝的每种原因都有一句中文', () => {
  const sql = read('packages/database/drizzle/0026_regional_providers.sql');
  const llm = read('packages/llm/src/managed.ts');
  const codes = [
    ...[...sql.matchAll(/admin\.refuse\(4\d\d,'([a-z_]+)'\)/g)].map(m => m[1]!),
    ...[.../type ManagedProblem =([^;]+);/.exec(llm)![1]!.matchAll(/'(\w+)'/g)].map(m => m[1]!),
    ...[...read('apps/admin-api/src/providers.ts').matchAll(/new Refusal\(\d+, '(\w+)'\)/g)].map(m => m[1]!)
  ];
  expect(new Set(codes).size).toBeGreaterThan(30);
  for (const code of codes) expect(copy.refusals, code).toHaveProperty(code);
});

test('503.1, 504.5, 506.1, 412.4 · 数据库里会出现的每种代码都有中文名', () => {
  const pairs: [string, Record<string, string>][] = [
    ['escalation_outcome', copy.noticeOutcomes],
    ['valid_outcome', copy.outcomes],
    ['job_state', copy.jobStates],
    ['job_operation', copy.jobNames],
    ['valid_kind', copy.turnKinds],
    ['memory_kind', copy.memoryKinds],
    ['valid_client', copy.clients],
    ['valid_reply_tone', copy.tones],
    ['complaints_kind', copy.complaintKinds],
    ['complaints_category', copy.complaintCategories],
    ['feedback_category', copy.feedbackCategories]
  ];
  for (const [check, names] of pairs)
    for (const code of allowed(check)) expect(names, `${check}: ${code}`).toHaveProperty(code);
  for (const code of intentLabels) expect(copy.intents).toHaveProperty(code);
  for (const code of reviewReasons) expect(copy.caseReason(`review:${code}`)).not.toContain(code);
  // Every alert the worker can raise.
  const alerts = read('packages/database/src/operations.ts');
  const raised = [...alerts.matchAll(/'([a-z]+(?:_[a-z]+)?)'/g)].map(m => m[1]);
  const steps = [.../watchedSteps = \[([^\]]+)\]/.exec(alerts)![1]!.matchAll(/'(\w+)'/g)].map(m => `step_${m[1]}`);
  expect(steps.length).toBeGreaterThan(3);
  for (const code of [
    'unanswered',
    'lost',
    'failed',
    'external',
    'online',
    'corrections',
    'unknown',
    'escalations',
    'backlog',
    'retention'
  ].concat(
    raised.filter(name => /^(screen|intent|turn)_/.test(name)),
    steps
  ))
    if (!/_health$/.test(code)) expect(copy.alertNames, code).toHaveProperty(code);
});

test('506.3 · 停用的后果写清楚，故障项的代号数据库收得下', () => {
  expect(copy.stopping.text).toMatch(/登录、投诉和删除数据也用不了/);
  expect(copy.stopping.speech).toMatch(/打字和说话照常/);
  for (const code of Object.values(copy.faults).flatMap(Object.keys)) expect(code).toMatch(/^[a-z_]{2,32}$/);
});

test('507.1 · 没有名字的代码照原样显示，外部模型写明是哪一家', () => {
  expect(copy.named(copy.actions, 'new_action')).toBe('new_action');
  expect(copy.named(copy.actions, null)).toBe('—');
  expect(copy.modelText('aliyun/qwen-plus-character/primary')).toBe('阿里云百炼 · qwen-plus-character');
  expect(copy.modelText('qwen3:8b/standby')).toBe('qwen3:8b/standby');
  expect(copy.auditTarget('local:lin')).toBe('lin');
  expect(copy.auditDetail({ account: 'local:lin', from: false, to: true })).toBe('账号：lin，原来：关，改为：开');
  expect(copy.auditDetail({ replies: 'locked' })).toBe('回复：不再当作未成年，账号仍然锁定');
});

test('505 · 看到别人的聊天这样的投诉先标出来，选了隐私的也标；答复过的、未成年申诉和别的不标', () => {
  const marked = (text: string | null, category = 'content', answered_at: string | null = null) =>
    copy.mayBeLeak({ text, category, answered_at });
  for (const text of [
    '我看到了别人的聊天',
    '里面有其他用户的记录',
    '回复里叫了别人的名字',
    '打开以后不是我的对话',
    "I can see someone else's messages",
    'It shows chats of other people'
  ])
    expect(marked(text), text).toBe(true);
  expect(marked('请问我的数据在哪里', 'privacy')).toBe(true);
  for (const text of ['回复太慢了', '这不是我想要的内容', '它说话像别人一样', null])
    expect(marked(text), `${text}`).toBe(false);
  expect(marked('我看到了别人的聊天', 'content', '2026-12-24T10:00:00Z')).toBe(false);
  expect(marked('说的是别人的账号', 'age')).toBe(false);
  // The longest complaint there can be, made of the words it looks for.
  for (const word of ['别人', '不是我的', '其他用户', 'someone ', 'other ']) {
    const since = performance.now();
    for (let n = 0; n < 100; n++) marked(word.repeat(2000).slice(0, 2000));
    expect(performance.now() - since, word).toBeLessThan(500);
  }
});
