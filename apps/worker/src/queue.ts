import type { Admission } from '@meetMOMO/momo-admission';
import { processJob, failJob, takeJob, localExtractor, type Database } from '@meetMOMO/momo-database';
export async function receive(db: Database, admitted?: Admission) {
  const job = await takeJob(db, undefined, undefined, admitted?.());
  if (!job) return false;
  try {
    await processJob(
      db,
      job,
      new Date(),
      async id => {
        const response = await fetch('http://mock:3000/cleanup', {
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
