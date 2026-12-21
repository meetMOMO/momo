import { protection } from '@meetmomo/momo-contract';

// Rest reminder after continuous use (MOMO-US-013 AC3). Pure functions over a small record of timestamps, so the
// rule can be tested without a browser clock. Nothing but times and the account name is kept: no message, draft or
// conversation. The record lives in this browser only, and is registered in docs/data-lifecycle.md.
//
// Continuous use starts with the first activity after a gap, and ends when the user does nothing for longer than
// `restGapMinutes` (an owner decision, provisional). A reminder is due at every full `restIntervalMinutes` after
// the start. It only ever says something: it never blocks sending, closes anything or touches a draft.
export type RestRecord = { user: string; start: number; last: number; next: number };
const minute = 60_000;
const interval = protection.restIntervalMinutes * minute;
const gap = protection.restGapMinutes * minute;

const fresh = (user: string, now: number): RestRecord => ({ user, start: now, last: now, next: now + interval });

// The user did something at `now`. Returns the record to keep.
export function touch(record: RestRecord | undefined, user: string, now: number): RestRecord {
  // Another account, a long absence, or a clock that went backwards: a new stretch begins.
  if (!record || record.user !== user || now - record.last > gap || now < record.last) return fresh(user, now);
  return { ...record, last: now };
}

// A timer looked at `now`, with no new activity. `hours` is how long the stretch has run when a reminder is due.
export function check(
  record: RestRecord | undefined,
  user: string,
  now: number
): { record: RestRecord | undefined; hours?: number } {
  if (!record || record.user !== user || now < record.last) return { record };
  // Away for longer than the gap: no reminder to someone who is not there. Their next action starts over.
  if (now - record.last > gap) return { record };
  if (now < record.next) return { record };
  const passed = Math.floor((now - record.start) / interval);
  return {
    record: { ...record, next: record.start + (passed + 1) * interval },
    hours: (passed * protection.restIntervalMinutes) / 60
  };
}
