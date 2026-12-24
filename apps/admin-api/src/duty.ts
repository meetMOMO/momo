import { assignment, type OncallPlan, type Receiver } from '@meetmomo/momo-admission';
import type { Database } from '@meetmomo/momo-database';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { call } from './database.js';
import type { Notify } from './notify.js';

// Goes on where the chat service stops (MOMO-US-504): it sends the notice nobody got, and asks the next person when nobody
// took the case in time. Only taking a case ends this. A message that arrived in a group says nothing about who read it.
export type Sent = { receiver: string; plan: string; shift: 'on' | 'off'; outcome: string; at: string };
export type Waiting = { case: string; reason: string; at: string; notices: Sent[] };
export type Step =
  | { act: 'wait' }
  | { act: 'unattended' }
  | { act: 'send'; receiver: Pick<Receiver, 'id' | 'name'>; plan: string; shift: 'on' | 'off' };

export const resendAfterMs = 60_000;
// Without a plan nobody has said how long someone may take.
const usualResponseMs = 300_000;
// The group itself, when no plan says whose turn it is.
const group = { id: 'group', name: '' };

export function nextStep(item: Waiting, plan: OncallPlan | undefined, now: number): Step {
  // An entry without a send says why there was none.
  const sent = item.notices.filter(({ outcome }) => outcome !== 'no_plan' && outcome !== 'deferred');
  const created = Date.parse(item.at);
  const arrived = sent.some(({ outcome }) => outcome === 'accepted');
  const { shift, chain } = plan ? assignment(plan, new Date(now)) : { shift: 'off' as const, chain: [] };
  const send = (receiver: Pick<Receiver, 'id' | 'name'>): Step => ({
    act: 'send',
    receiver,
    plan: plan?.version ?? 'none',
    shift
  });
  const tried = new Set(sent.map(({ receiver }) => receiver));
  const next = chain.find(({ id }) => !tried.has(id));
  const resent = sent.some(({ at }) => Date.parse(at) >= created + resendAfterMs);
  if (!arrived && !resent) {
    if (now < created + resendAfterMs) return { act: 'wait' };
    return send(next ?? chain[0] ?? group);
  }
  const last = Math.max(...sent.map(({ at }) => Date.parse(at)));
  if (now < last + (plan ? plan.responseSeconds * 1000 : usualResponseMs)) return { act: 'wait' };
  return next ? send(next) : { act: 'unattended' };
}

export type Duty = {
  db: Database;
  key: string;
  plan: () => OncallPlan | undefined;
  notify: Notify;
  timeoutMs?: number;
};
export async function lookAfter({ db, key, plan, notify, timeoutMs = 10_000 }: Duty, now = Date.now()) {
  for (const item of await call<Waiting[]>(db, 'waiting_cases', key)) {
    const step = nextStep(item, plan(), now);
    if (step.act === 'unattended') await call(db, 'case_unattended', key, item.case);
    if (step.act !== 'send') continue;
    // Nothing when somebody took the case meanwhile, or another notice is on its way.
    const notice = await call<string | null>(
      db,
      'start_notice',
      key,
      item.case,
      step.plan,
      step.receiver.id,
      step.shift
    );
    if (!notice) continue;
    const signal = AbortSignal.timeout(timeoutMs);
    const outcome = await notify(
      { case: item.case, reason: item.reason, at: item.at, duty: step.receiver.name },
      signal
    ).then(
      () => 'accepted',
      () => (signal.aborted ? 'timeout' : 'error')
    );
    await call(db, 'finish_notice', key, notice, outcome);
  }
}

export function startDuty(duty: Duty, everyMs = 15_000) {
  let running = Promise.resolve();
  let stopped = false;
  let timer: NodeJS.Timeout;
  const round = () => {
    running = lookAfter(duty)
      .catch(error => logger.warn('duty_round_failed', { error: errorCode((error as Error)?.cause ?? error) }))
      .then(() => {
        if (!stopped) timer = setTimeout(round, everyMs);
      });
  };
  round();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
