import { processJob, failJob, takeJob, type Database } from '@aiao/ember-database';
export async function receive(db: Database) {
  const job = await takeJob(db);
  if (!job) return false;
  try {
    await processJob(db, job, new Date(), async id => {
      const response = await fetch('http://mock:3000/cleanup', {
        method: 'POST',
        body: id,
        signal: AbortSignal.timeout(2500),
        redirect: 'error'
      });
      if (!response.ok) throw new Error('mock failed');
      return response.text();
    });
  } catch {
    await failJob(db, job);
  }
  return true;
}
