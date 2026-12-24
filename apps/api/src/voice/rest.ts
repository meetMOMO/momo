import { protection } from '@meetmomo/momo-contract';
import { replyLanguage } from '@meetmomo/momo-core';
import type { Engine } from '../chat/engine.js';
import type { Session } from '../chat/store.js';
import type { Opening } from './call.js';
import type { NoticeShelf } from './notices.js';

// After every two hours of talking without a real pause, a voice says that a rest would be good (MOMO-US-013, 623). It
// counts per account, so changing from a device to a phone is no pause.
export function restTimer(engine: Engine, shelf: NoticeShelf) {
  const stretches = new Map<string, { last: number; next: number }>();
  const interval = protection.restIntervalMinutes * 60_000;
  const gap = protection.restGapMinutes * 60_000;
  return async ({ user }: Session, text: string): Promise<Opening | undefined> => {
    const at = engine.clock().getTime();
    const stretch = stretches.get(user);
    const going = stretch && at - stretch.last <= gap && at >= stretch.last;
    const due = going && at >= stretch.next;
    if (stretches.size > 10_000)
      for (const [other, { last }] of stretches) if (at - last > gap) stretches.delete(other);
    const now = { last: at, next: going ? stretch.next : at + interval };
    stretches.set(user, now);
    const notice = due ? await shelf.say('rest', replyLanguage(text)) : undefined;
    return notice && { ...notice, told: () => void ((stretches.get(user) ?? now).next = at + interval) };
  };
}
export type RestTimer = ReturnType<typeof restTimer>;
