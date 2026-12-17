import type { Admission } from '@meetmomo/momo-admission';
import {
  processJob,
  failJob,
  takeJob,
  localExtractor,
  type Database,
  type Understander
} from '@meetmomo/momo-database';
// The cleanup receiver is the mock service in every current profile. The worker's entry point passes it in.
// `understand` is the optional local extraction model for people and traits (MOMO-US-110, 111).
export async function receive(
  db: Database,
  admitted?: Admission,
  cleanup = new URL('http://mock:3000/cleanup'),
  understand?: Understander
) {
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
      {
        ...localExtractor,
        ...(admitted ? { admit: (user: string) => admitted().includes(user) } : {}),
        ...(understand ? { understand } : {})
      }
    );
  } catch {
    await failJob(db, job);
  }
  return true;
}
