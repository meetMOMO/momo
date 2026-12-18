import { errorCode, logger, type Fields } from '@meetmomo/momo-probe/log';
import { Denied, Stale } from './store.js';

// Recheck a claim while a provider call is in flight. Only a definite answer revokes the call: the turn is
// stale (lease, versions, removal) or the account is no longer admitted. A check that fails for any other
// reason (pool or statement timeout, a dropped connection, a deadlock retry) proves neither, so the call
// continues: the provider timeout still bounds it and the commit revalidates the lease and versions. Treating
// such a failure as revocation would leave the lease held, and the user's turn stuck, until it expired.
export function watchClaim(
  check: () => Promise<unknown>,
  until: AbortSignal,
  intervalMs = 250,
  context: Fields = {}
): { revoked: AbortSignal; stop(): void } {
  const revoked = new AbortController();
  let rechecking = false;
  let stopped = false;
  let warned = false;
  const timer = setInterval(async () => {
    if (stopped || rechecking || until.aborted || revoked.signal.aborted) return;
    rechecking = true;
    try {
      await check();
    } catch (error) {
      if (stopped) return;
      if (error instanceof Stale || error instanceof Denied) revoked.abort();
      else if (!warned) {
        warned = true;
        // The call continues and the commit revalidates. One line per call, not one per tick during an outage.
        logger.warn('claim_recheck_failed', { ...context, error: errorCode(error) });
      }
    } finally {
      rechecking = false;
    }
  }, intervalMs);
  return {
    revoked: revoked.signal,
    stop() {
      stopped = true;
      clearInterval(timer);
    }
  };
}
