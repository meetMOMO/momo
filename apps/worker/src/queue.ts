import type { Admission } from '@meetmomo/momo-admission';
import { processJob, failJob, takeJob, localExtractor, type Database } from '@meetmomo/momo-database';
// The cleanup receiver is the mock service in every current profile. The worker's entry point passes it in.
export async function receive(db: Database, admitted?: Admission, cleanup = new URL('http://mock:3000/cleanup')) {
  const job = await takeJob(db, undefined, undefined, admitted?.());
  if (!job) return false;
  try {
    await processJob(
      db,
      job,
      new Date(),
      async id => {
        const response = await fetch(cleanup, {
          method: 'POST',
          body: id,
          signal: AbortSignal.timeout(2500),
          redirect: 'error'
        });
        if (!response.ok) throw new Error('mock failed');
        return response.text();
      },
      admitted ? { ...localExtractor, admit: user => admitted().includes(user) } : localExtractor
    );
  } catch {
    await failJob(db, job);
  }
  return true;
}
