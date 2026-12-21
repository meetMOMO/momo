// 211: free-chat trial bookkeeping only. No transcripts, no account names, no replies in these files or in the summary.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';

const days = 7;
const code = z.string().regex(/^[\w.:/-]{1,128}$/);
const note = z.string().trim().min(1).max(120);
const zone = code.refine(name => Intl.supportedValuesOf('timeZone').includes(name) || name === 'UTC');
const rule = z.string().trim().min(1).max(240);

const rules = z.strictObject({
  batch: code,
  registeredOn: z.iso.date(),
  firstDay: z.iso.date(),
  timezone: zone,
  participants: z
    .array(z.strictObject({ alias: code, outsideDevelopment: z.boolean() }))
    .min(1)
    .refine(list => new Set(list.map(p => p.alias)).size === list.length, '参与者代号不能重复'),
  config: z.strictObject({
    build: code,
    model: code,
    persona: code,
    switches: z.strictObject({
      userAdmission: z.literal('closed'),
      greeting: z.literal('off'),
      voice: z.literal('off'),
      memory: z.enum(['on', 'off'])
    })
  }),
  rules: z.strictObject({ continue: rule, adjust: rule, stop: rule })
});

const intents = ['yes', 'unsure', 'no'];
const row = z
  .strictObject({
    day: z.int().min(1).max(days),
    date: z.iso.date(),
    opened: z.enum(['self', 'prompted', 'no']),
    turns: z.int().min(0).max(500),
    tomorrow: z.enum(intents),
    reason: note
  })
  .refine(r => (r.opened === 'no') === (r.turns === 0), '没打开的那天轮数为 0，打开的那天至少一轮');
const record = z.strictObject({
  batch: code,
  participant: code,
  config: z.strictObject({ build: code, model: code, persona: code }),
  rows: z.array(row).length(days),
  withdrewAfterDay: z
    .int()
    .min(0)
    .max(days - 1)
    .nullable(),
  decisive: z
    .strictObject({
      day: z.int().min(1).max(days),
      turn: z.int().min(1),
      effect: z.enum(['toward', 'away']),
      reason: note
    })
    .nullable()
});

export function createRules() {
  return {
    batch: null,
    registeredOn: null,
    firstDay: null,
    timezone: 'Asia/Shanghai',
    participants: [
      { alias: null, outsideDevelopment: null },
      { alias: null, outsideDevelopment: null },
      { alias: null, outsideDevelopment: null }
    ],
    config: {
      build: null,
      model: null,
      persona: null,
      switches: { userAdmission: 'closed', greeting: 'off', voice: 'off', memory: null }
    },
    rules: { continue: null, adjust: null, stop: null }
  };
}

export function createRecord(participant = null) {
  return {
    batch: null,
    participant,
    config: { build: null, model: null, persona: null },
    rows: Array.from({ length: days }, (_, i) => ({
      day: i + 1,
      date: null,
      opened: null,
      turns: null,
      tomorrow: null,
      reason: null
    })),
    withdrewAfterDay: null,
    decisive: null
  };
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map(key => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
const score = { yes: 1, unsure: 0, no: -1 };
const shift = rows => {
  const delta = score[rows[days - 1].tomorrow] - score[rows[0].tomorrow];
  return delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
};

// Summarises facts only. The continue/adjust/stop conclusion is written by the product owner against the frozen rule sheet.
export function summarize(rulesInput, recordInputs, now = new Date()) {
  assert.ok(rulesInput, '缺少判定规则，不能汇总');
  const sheet = rules.safeParse(rulesInput);
  assert.ok(sheet.success, '规则表不全或格式有误，请核对批次、日期、参与者、构建、模型、角色、开关和三条规则');
  const plan = sheet.data;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: plan.timezone }).format(now);
  assert.ok(plan.registeredOn < plan.firstDay, '规则登记日期必须早于第一天');
  assert.ok(plan.registeredOn <= today, '规则登记日期不能晚于今天');
  assert.ok(Array.isArray(recordInputs) && recordInputs.length > 0, '没有任何参与者记录');
  const parsed = recordInputs.map(input => {
    const checked = record.safeParse(input);
    assert.ok(
      checked.success,
      '记录不全或格式有误，请核对每人七行、意愿、原因和最影响意愿的一轮，不能含聊天原文或账号'
    );
    return checked.data;
  });
  const aliases = plan.participants.map(p => p.alias);
  assert.equal(new Set(parsed.map(r => r.participant)).size, parsed.length, '同一参与者的记录出现多份');
  for (const r of parsed) assert.ok(aliases.includes(r.participant), '记录里有规则表未登记的参与者');
  const missing = aliases.filter(alias => !parsed.some(r => r.participant === alias));
  assert.equal(missing.length, 0, `登记的参与者缺记录：${missing.join('、')}。中途放弃也要交满七行，不能剔除`);

  const people = aliases.map(alias => {
    const r = parsed.find(item => item.participant === alias);
    assert.equal(r.batch, plan.batch, '记录属于另一批');
    assert.deepEqual(
      r.config,
      { build: plan.config.build, model: plan.config.model, persona: plan.config.persona },
      '构建、模型或角色与规则表不一致，请另起一批'
    );
    for (const [i, d] of r.rows.entries()) {
      assert.equal(d.day, i + 1, '天序号须从 1 到 7 依次排列');
      assert.equal(Date.parse(d.date) - Date.parse(plan.firstDay), i * 86400000, '日期须从第一天起连续');
      assert.ok(d.date > plan.registeredOn, '记录日期早于规则登记日期');
      assert.ok(d.date <= today, '不能提交未来记录');
      if (r.withdrewAfterDay !== null && d.day > r.withdrewAfterDay)
        assert.equal(d.opened, 'no', '已标记放弃之后不应再有打开记录');
    }
    const total = r.rows.reduce((sum, d) => sum + d.turns, 0);
    if (total === 0) assert.equal(r.decisive, null, '一轮都没聊时不应填写最影响意愿的一轮');
    else {
      assert.ok(r.decisive, '聊过的参与者须指出最影响意愿的一轮');
      assert.ok(r.rows[r.decisive.day - 1].turns >= r.decisive.turn, '最影响意愿的一轮须是当天实际聊过的轮次');
    }
    const count = kind => r.rows.filter(d => d.opened === kind).length;
    const tally = intent => r.rows.filter(d => d.tomorrow === intent).length;
    return {
      participant: alias,
      outsideDevelopment: plan.participants.find(p => p.alias === alias).outsideDevelopment,
      selfReturnDays: count('self'),
      promptedDays: count('prompted'),
      notOpenedDays: count('no'),
      totalTurns: total,
      intent: {
        sequence: r.rows.map(d => d.tomorrow),
        yes: tally('yes'),
        unsure: tally('unsure'),
        no: tally('no'),
        change: shift(r.rows)
      },
      withdrewAfterDay: r.withdrewAfterDay,
      decisive: r.decisive
    };
  });
  const sum = key => people.reduce((acc, p) => acc + p[key], 0);
  return {
    batch: plan.batch,
    rulesDigest: createHash('sha256').update(canonical(plan)).digest('hex').slice(0, 16),
    registeredOn: plan.registeredOn,
    firstDay: plan.firstDay,
    denominator: { participants: people.length, personDays: people.length * days },
    totals: {
      selfReturnDays: sum('selfReturnDays'),
      promptedDays: sum('promptedDays'),
      notOpenedDays: sum('notOpenedDays'),
      totalTurns: sum('totalTurns'),
      withdrew: people.filter(p => p.withdrewAfterDay !== null).length
    },
    advice: {
      atLeastThree: people.length >= 3,
      someoneOutsideDevelopment: people.some(p => p.outsideDevelopment)
    },
    people,
    conclusion: null
  };
}

if (import.meta.main) {
  const [action, ...args] = process.argv.slice(2);
  const usage = [
    'node scripts/review/free-trial.mjs rules <规则表.json>',
    'node scripts/review/free-trial.mjs record <记录.json> [参与者代号]',
    'node scripts/review/free-trial.mjs check <规则表.json> <记录.json>...'
  ].join('\n');
  const write = (path, data) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  };
  if (action === 'rules' && args.length === 1) write(args[0], createRules());
  else if (action === 'record' && args.length >= 1 && args.length <= 2) write(args[0], createRecord(args[1] ?? null));
  else if (action === 'check' && args.length >= 2) {
    const read = path => JSON.parse(readFileSync(path, 'utf8'));
    assert.ok(existsSync(args[0]), '缺少判定规则，不能汇总');
    console.log(JSON.stringify(summarize(read(args[0]), args.slice(1).map(read))));
  } else {
    console.error(usage);
    process.exitCode = 2;
  }
}
