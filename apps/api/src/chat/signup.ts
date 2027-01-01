import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPlan } from '@meetmomo/momo-admission';
import {
  invitationRegion,
  recordRegistration,
  redeemInvitation,
  signupOpen,
  type Database
} from '@meetmomo/momo-database';
import { adultAge, openRegisterRequest, registerRequest, signupNoticeVersion } from '@meetmomo/momo-contract';
import { createAccount, createAppleAccount, knownTimezone } from './local-account.js';
import type { LoginLimiter } from './login-limit.js';
import type { Places } from './places.js';
import { Denied, Refused } from './store.js';

// Signup by invitation on a server (MOMO-US-404).

// What the running programs have to look like before anyone real may sign up. The command that opens signup prints
// these, and the API asks again for every request: the settings and the evidence can change while the switch stays on.
export type SignupSettings = {
  signup?: 'invited' | 'open';
  checks: boolean;
  trial: boolean;
  transcription?: { own: string } | { external: unknown };
  devices?: { mode: string };
  // The rest is MOMO-US-206: who is on duty, the number people in danger get, and what `evidence` holds.
  oncall?: { plan?: string };
  support?: { line?: { checked: string } };
  models?: { reply: { model: string }; safety?: { own: { model: string; digest?: string } } };
  evidence?: string;
  placement?: { home?: string };
};

// One night may go wrong before the copy counts as missing. deploy/server/backup.sh uses the same number.
const copyLastsMs = 36 * 3_600_000;
// Written by hand or by a script, so nothing about their content is certain.
type Evidence = {
  at?: string;
  region?: unknown;
  passed?: unknown;
  date?: string;
  decidedBy?: unknown;
  report?: unknown;
  reply?: { model?: unknown };
  safety?: { model?: unknown; digest?: unknown };
};
const read = (folder: string | undefined, name: string): Evidence | Evidence[] | undefined => {
  try {
    return folder ? JSON.parse(readFileSync(join(folder, name), 'utf8')) : undefined;
  } catch {
    return;
  }
};
// Written by the nightly backup, once its copy was read back from the other place.
function copied(folder: string | undefined, now: Date) {
  const age = now.getTime() - Date.parse(String([read(folder, 'offsite.json')].flat()[0]?.at));
  return age > -3_600_000 && age < copyLastsMs;
}
// Written by `momo.sh duty test` once the group on duty got its message, and taken away when there is another group or
// none. The address itself stays with the console.
const reached = (folder: string | undefined) =>
  !Number.isNaN(Date.parse(String([read(folder, 'duty.json')].flat()[0]?.at)));
// The conclusion of MOMO-US-409, filled in by whoever decided. It holds for the models that were tested, not for others.
const filled = (value: unknown) =>
  typeof value === 'string' &&
  !!value.trim() &&
  !/^(?:待定|未定|暂无|无|tbd|todo|tba|none|n\/a|-+)$/i.test(value.trim());
type Models = SignupSettings['models'];
const file = 'evidence/409.json';
function gapIn({ passed, date, decidedBy, report, reply, safety }: Evidence, models: Models, now: Date) {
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
// One conclusion, or a list with one per region and model. Without a region it is about the server's own.
const conclusions = (folder: string | undefined, region: string | undefined, home: string | undefined) =>
  [read(folder, '409.json') ?? []].flat().filter(found => (found?.region ?? home) === region);
function evaluationGap({ evidence, models, placement }: SignupSettings, now: Date, region = placement?.home) {
  // Nobody replies there, which is a gap of its own. Whoever reads this must not go and change the conclusion for it.
  if (models?.reply.model === '') return;
  const found = conclusions(evidence, region, placement?.home);
  const gaps = found.map(conclusion => gapIn(conclusion, models, now));
  if (!gaps.length) return `没有外部模型评测（409）的结论。把 evaluation.example.json 复制成 ${file}，照评测结果填好`;
  return gaps.includes(undefined) ? undefined : gaps[0];
}
// Which reply models were evaluated for a region. The console switches to no other once people live there.
export function evaluated({ evidence, models, placement }: SignupSettings, now = new Date()) {
  const found: Record<string, string[]> = {};
  for (const conclusion of [read(evidence, '409.json') ?? []].flat()) {
    const region = conclusion?.region ?? placement?.home;
    const model = conclusion?.reply?.model;
    if (typeof region !== 'string' || typeof model !== 'string' || !models) continue;
    if (!gapIn(conclusion, { ...models, reply: { model } }, now)) (found[region] ??= []).push(model);
  }
  return found;
}

export function signupBlockers(settings: SignupSettings, now = new Date(), region?: string) {
  const { signup, checks, trial, transcription, devices, oncall, support, evidence } = settings;
  const evaluation = evaluationGap(settings, now, region);
  return [
    ...(signup === 'open' ? ['现在谁都可以注册，不用邀请码。要去掉 MOMO_SIGNUP=open'] : []),
    ...(checks ? [] : ['安全检查没有打开。要在 .env 里填 MOMO_SAFETY_PROVIDER=local，用自己的千问检查']),
    ...(transcription && 'external' in transcription
      ? ['语音识别还在用外部接口。要把 MOMO_ASR_BASE_URL 换成自己的服务，或者留空关掉']
      : []),
    ...(trial ? ['没通过评估的理解模型还在试用。要去掉 MOMO_UNDERSTAND_TRIAL'] : []),
    ...(devices?.mode === 'trial' ? ['小智设备还开着试用。要把 MOMO_DEVICES 换成 on 或 off'] : []),
    ...(loadPlan(oncall?.plan) ? [] : ['没有值班表。把 oncall.example.json 复制成 duty/oncall.json，填好真实的值班人']),
    ...(reached(evidence)
      ? []
      : ['值班群还没有收到过测试通知，或者收到以后换过群。填好值班群并部署，再运行 ./momo.sh duty test']),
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

// What only the console can put right. A restore stops every provider and closes every region, and the console stays as
// closed as the page until `momo.sh reopen`, so that command cannot wait for these (MOMO-US-508). Nothing is sent to
// anybody before they are done, and whoever needs help gets it all the same.
export const forConsole = ['后台里还没有开放这个区域', '没有能用的回复供应商'] as const;
// The same for every region (MOMO-US-214). Whoever has none of their own belongs to the server's.
export async function regionBlockers(settings: SignupSettings, places?: Places, now = new Date()) {
  const home = settings.placement?.home ?? 'unknown';
  const found = new Map<string, string[]>();
  const regions = (await places?.all()) ?? [];
  if (!regions.some(({ code }) => code === home)) found.set(home, signupBlockers(settings, now));
  for (const { code, opened, engine, phone_checked } of regions) {
    const model = engine.closed ? undefined : engine.provider.external?.model;
    const checked = phone_checked ?? (code === home ? settings.support?.line?.checked : undefined);
    const gaps = signupBlockers(
      {
        ...settings,
        models: settings.models && { ...settings.models, reply: { model: model ?? '' } },
        transcription: engine.externalTranscription && { external: true },
        support: engine.support?.line && checked ? { line: { checked } } : undefined
      },
      now,
      code
    );
    found.set(code, [...(opened ? [] : [forConsole[0]]), ...(model ? [] : [forConsole[1]]), ...gaps]);
  }
  return found;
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

// Somebody Apple vouches for has no name and no password to give (MOMO-US-615). Everything else is asked of them too.
const unnamed = { user: true, password: true } as const;
const nameless = { user: undefined, password: undefined };
const newAccount = (
  db: Database,
  { user, password }: { user?: string; password?: string },
  apple: string | undefined,
  ...rest: [region: string | (() => string), around: Parameters<typeof createAccount>[4]]
) => (apple ? createAppleAccount(db, apple, ...rest) : createAccount(db, user!, password!, ...rest));

export async function signUp(
  db: Database,
  body: unknown,
  {
    source,
    wrongCodes,
    ready,
    now,
    region,
    apple
  }: {
    source: string;
    wrongCodes: LoginLimiter;
    // The regions that take new people now, and the one of an invitation that names none.
    ready: ReadonlySet<string>;
    now: Date;
    region: string;
    // Who Apple says it is.
    apple?: string;
  }
) {
  const asked = registerRequest.extend({ timezone: knownTimezone.optional() });
  const form = apple ? { ...nameless, ...asked.omit(unnamed).parse(body) } : asked.parse(body);
  const { invitation, birthDate, contact, notice, timezone } = form;
  if (!ready.size || !(await signupOpen(db))) throw new Refused('closed');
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
    let place = region;
    const account = await newAccount(db, form, apple, () => place, {
      // Before the name is looked at, so that a bad code never tells whether a name exists.
      before: async tx => {
        used = await redeemInvitation(tx, invitation);
        if (!used) {
          wrong = true;
          throw new Refused('invitation');
        }
        place = (await invitationRegion(tx, used)) ?? region;
        // The invitation stays good for when the region is ready.
        if (!ready.has(place)) throw new Refused('closed');
      },
      after: (tx, account) =>
        recordRegistration(tx, account, signupNoticeVersion, {
          invitation: used!,
          birthYear: Number(birthDate.slice(0, 4)),
          contact
        })
    });
    return { user: account, timezone, region: place };
  } finally {
    if (!wrong) wrongCodes.release(source);
  }
}

// Anyone, with a name and a password, while a server is debugged (D-41). The master switch still closes it at once.
// Every try counts, also a taken name: nobody can collect names or accounts from one place.
export async function signUpOpenly(
  db: Database,
  body: unknown,
  { source, tries, region, apple }: { source: string; tries: LoginLimiter; region: string; apple?: string }
) {
  const asked = openRegisterRequest.extend({ timezone: knownTimezone.optional() });
  const form = apple ? { ...nameless, ...asked.omit(unnamed).parse(body) } : asked.parse(body);
  const { notice, timezone } = form;
  if (!(await signupOpen(db))) throw new Refused('closed');
  if (notice !== signupNoticeVersion) throw new Refused('notice_changed');
  tries.take(source);
  const account = await newAccount(db, form, apple, region, {
    after: (tx, account) => recordRegistration(tx, account, signupNoticeVersion, 'open')
  });
  return { user: account, timezone, region };
}
