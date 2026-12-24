import { recordRegistration, redeemInvitation, signupOpen, type Database } from '@meetmomo/momo-database';
import { adultAge, registerRequest, signupNoticeVersion, type RegisterError } from '@meetmomo/momo-contract';
import { createAccount, knownTimezone } from './local-account.js';
import type { LoginLimiter } from './login-limit.js';
import { Denied } from './store.js';

// Signup by invitation on a server (MOMO-US-404).

// What the running programs have to look like before anyone real may sign up. The command that opens signup prints
// these, and the API asks again for every request, because the settings can change while the switch stays on.
export type SignupSettings = {
  checks: boolean;
  trial: boolean;
  transcription?: { own: string } | { external: unknown };
  devices?: { mode: string };
};
export function signupBlockers({ checks, trial, transcription, devices }: SignupSettings) {
  return [
    ...(checks ? [] : ['安全检查没有打开。要在 .env 里填 MOMO_SAFETY_PROVIDER=local，用自己的千问检查']),
    ...(transcription && 'external' in transcription
      ? ['语音识别还在用外部接口。要把 MOMO_ASR_BASE_URL 换成自己的服务，或者留空关掉']
      : []),
    ...(trial ? ['没通过评估的理解模型还在试用。要去掉 MOMO_UNDERSTAND_TRIAL'] : []),
    ...(devices?.mode === 'trial' ? ['小智设备还开着试用。要把 MOMO_DEVICES 换成 on 或 off'] : [])
  ];
}

export class Refused extends Error {
  constructor(public reason: RegisterError) {
    super(reason);
  }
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
