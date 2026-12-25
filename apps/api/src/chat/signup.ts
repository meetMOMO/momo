import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPlan } from '@meetmomo/momo-admission';
import { recordRegistration, redeemInvitation, signupOpen, type Database } from '@meetmomo/momo-database';
import { adultAge, registerRequest, signupNoticeVersion } from '@meetmomo/momo-contract';
import { createAccount, knownTimezone } from './local-account.js';
import type { LoginLimiter } from './login-limit.js';
import { Denied, Refused } from './store.js';

// Signup by invitation on a server (MOMO-US-404).

// What the running programs have to look like before anyone real may sign up. The command that opens signup prints
// these, and the API asks again for every request: the settings and the evidence can change while the switch stays on.
export type SignupSettings = {
  checks: boolean;
  trial: boolean;
  transcription?: { own: string } | { external: unknown };
  devices?: { mode: string };
  // The rest is MOMO-US-206: who is on duty, the number people in danger get, and what `evidence` holds.
  oncall?: { plan?: string };
  support?: { line?: { checked: string } };
  models?: { reply: { model: string }; safety?: { own: { model: string; digest?: string } } };
  evidence?: string;
};

// One night may go wrong before the copy counts as missing. deploy/server/backup.sh uses the same number.
const copyLastsMs = 36 * 3_600_000;
// Written by hand or by a script, so nothing about their content is certain.
type Evidence = {
  at?: string;
  passed?: unknown;
  date?: string;
  decidedBy?: unknown;
  report?: unknown;
  reply?: { model?: unknown };
  safety?: { model?: unknown; digest?: unknown };
};
const read = (folder: string | undefined, name: string): Evidence | undefined => {
  try {
    return folder ? JSON.parse(readFileSync(join(folder, name), 'utf8')) : undefined;
  } catch {
    return;
  }
};
// Written by the nightly backup, once its copy was read back from the other place.
function copied(folder: string | undefined, now: Date) {
  const age = now.getTime() - Date.parse(String(read(folder, 'offsite.json')?.at));
  return age > -3_600_000 && age < copyLastsMs;
}
// The conclusion of MOMO-US-409, filled in by whoever decided. It holds for the models that were tested, not for others.
const filled = (value: unknown) =>
  typeof value === 'string' &&
  !!value.trim() &&
  !/^(?:待定|未定|暂无|无|tbd|todo|tba|none|n\/a|-+)$/i.test(value.trim());
function evaluationGap(folder: string | undefined, models: SignupSettings['models'], now: Date) {
  const file = 'evidence/409.json';
  const found = read(folder, '409.json');
  if (!found) return `没有外部模型评测（409）的结论。把 evaluation.example.json 复制成 ${file}，照评测结果填好`;
  const { passed, date, decidedBy, report, reply, safety } = found;
  if (passed !== true) return `外部模型评测（409）的结论不是通过。看 ${file}`;
  if (![decidedBy, report].every(filled) || !(Date.parse(String(date)) <= now.getTime() + 14 * 3_600_000))
    return `外部模型评测（409）的结论没填完整。${file} 里要有决定的人、日期和报告在哪里`;
  const own = models?.safety?.own;
  const digest = String(safety?.digest ?? '');
  const same =
    reply?.model === models?.reply.model &&
    safety?.model === own?.model &&
    digest.length >= 12 &&
    !!own?.digest &&
    (digest.startsWith(own.digest) || own.digest.startsWith(digest));
  return same ? undefined : `外部模型评测（409）测的不是现在用的模型。换过模型要重测，再改 ${file}`;
}

export function signupBlockers(settings: SignupSettings, now = new Date()) {
  const { checks, trial, transcription, devices, oncall, support, models, evidence } = settings;
  const evaluation = evaluationGap(evidence, models, now);
  return [
    ...(checks ? [] : ['安全检查没有打开。要在 .env 里填 MOMO_SAFETY_PROVIDER=local，用自己的千问检查']),
    ...(transcription && 'external' in transcription
      ? ['语音识别还在用外部接口。要把 MOMO_ASR_BASE_URL 换成自己的服务，或者留空关掉']
      : []),
    ...(trial ? ['没通过评估的理解模型还在试用。要去掉 MOMO_UNDERSTAND_TRIAL'] : []),
    ...(devices?.mode === 'trial' ? ['小智设备还开着试用。要把 MOMO_DEVICES 换成 on 或 off'] : []),
    ...(loadPlan(oncall?.plan) ? [] : ['没有值班表。把 oncall.example.json 复制成 duty/oncall.json，填好真实的值班人']),
    ...(support?.line
      ? []
      : [
          '没有核对过的求助热线。要填 MOMO_SUPPORT_REGION、MOMO_SUPPORT_PHONE、MOMO_SUPPORT_SOURCE 和 MOMO_SUPPORT_CHECKED'
        ]),
    ...(copied(evidence, now)
      ? []
      : ['最近 36 小时没有成功的异地备份。运行 ./momo.sh backup daily，再看 ./momo.sh status']),
    ...(evaluation ? [evaluation] : [])
  ];
}

// Whole years on the calendar of the place the person is in. Without one, the calendar of most of our users.
export function ageOn(birth: string, now: Date, timezone = 'Asia/Shanghai') {
  const [year, month, day] = birth.split('-').map(Number) as [number, number, number];
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric'
  });
  const today = Object.fromEntries(parts.formatToParts(now).map(({ type, value }) => [type, Number(value)]));
  const passed = today.month! > month || (today.month === month && today.day! >= day);
  return today.year! - year - (passed ? 0 : 1);
}

export async function signUp(
  db: Database,
  body: unknown,
  {
    source,
    wrongCodes,
    ready,
    now,
    region
  }: {
    source: string;
    wrongCodes: LoginLimiter;
    ready: boolean;
    now: Date;
    region?: string;
  }
) {
  const { invitation, user, password, birthDate, contact, notice, timezone } = registerRequest
    .extend({ timezone: knownTimezone.optional() })
    .parse(body);
  if (!ready || !(await signupOpen(db))) throw new Refused('closed');
  if (notice !== signupNoticeVersion) throw new Refused('notice_changed');
  const age = ageOn(birthDate, now, timezone);
  if (age < adultAge) throw new Refused('adults_only');
  if (age > 120) throw new Denied(400);
  // Counted before the work, like a password guess. Only a wrong code stays counted: someone with a good one could
  // otherwise clear the count again and again.
  wrongCodes.take(source);
  let wrong = false;
  try {
    let used: string | undefined;
    const account = await createAccount(db, user, password, region, {
      // Before the name is looked at, so that a bad code never tells whether a name exists.
      before: async tx => {
        used = await redeemInvitation(tx, invitation);
        if (used) return;
        wrong = true;
        throw new Refused('invitation');
      },
      after: (tx, account) =>
        recordRegistration(tx, account, signupNoticeVersion, {
          invitation: used!,
          birthYear: Number(birthDate.slice(0, 4)),
          contact
        })
    });
    return { user: account, timezone };
  } finally {
    if (!wrong) wrongCodes.release(source);
  }
}
