import { sql } from 'drizzle-orm';
import type { OnboardingChoice, OnboardingState } from '@meetmomo/momo-contract';
import { consent, setFeatures } from './privacy.js';
import type { AccountRow, Transaction } from './index.js';

// First-run explanation of what Momo can remember (MOMO-US-112). It only records how the explanation was resolved.
// Choosing goes through the same switches as the memory page, and nothing here turns anything on by itself.
type Account = AccountRow;

// 'pending' shows the explanation. 'skipped' may still get the one reminder. Everything else needs nothing.
export function onboardingState(a: Pick<Account, 'onboarding' | 'memory' | 'memory_hint_at'>): OnboardingState {
  if (a.onboarding === null) return 'pending';
  return a.onboarding === 'skipped' && !a.memory && a.memory_hint_at === null ? 'skipped' : 'done';
}

// Going straight to chatting is a decision too. It changes no switch, and a second call changes nothing.
export async function skipOnboarding(tx: Transaction, a: Pick<Account, 'user_id' | 'onboarding'>) {
  if (a.onboarding !== null) return;
  await tx.execute(
    sql`update accounts set onboarding='skipped',onboarding_at=clock_timestamp() where user_id=${a.user_id} and onboarding is null`
  );
}

// Applies exactly the selected items in one transaction. False when the explanation was already resolved: the
// switches are then only changed from the memory page, so a stale tab cannot overwrite a later decision.
export async function chooseOnboarding(
  tx: Transaction,
  a: Account,
  choice: Extract<OnboardingChoice, { action: 'choose' }>
) {
  if (a.onboarding !== null) return false;
  await tx.execute(
    sql`update accounts set onboarding='chosen',onboarding_at=clock_timestamp() where user_id=${a.user_id} and onboarding is null`
  );
  if (choice.memory) await consent(tx, a, true);
  const { reflection, events, people, traits } = choice;
  return setFeatures(tx, a, { reflection, events, people, traits }, choice.memory);
}

// An explicit change on the memory page while the explanation is still pending is itself the user's decision: the
// state becomes 'chosen' with that change applied, so a first-run form left open in another window cannot overwrite it
// (it gets the same 409 as any stale form). Nothing here changes a switch.
export async function resolveOnboarding(tx: Transaction, a: Pick<Account, 'user_id' | 'onboarding'>) {
  if (a.onboarding !== null) return;
  await tx.execute(
    sql`update accounts set onboarding='chosen',onboarding_at=clock_timestamp() where user_id=${a.user_id} and onboarding is null`
  );
}

// The reminder is claimed once, atomically: of two windows sending the same kind of message, one gets it. It
// stops for good when memory is on, and never turns anything on.
export async function claimMemoryHint(tx: Transaction, a: Pick<Account, 'user_id'>) {
  const claimed = await tx.execute(
    sql`update accounts set memory_hint_at=clock_timestamp() where user_id=${a.user_id} and onboarding='skipped' and memory_hint_at is null and not memory`
  );
  return !!claimed.rowCount;
}
