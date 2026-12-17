import { appendFileSync, readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { sql, connect, queueHealth } from '@meetmomo/momo-database';
const file = '/tmp/momo-samples.jsonl';
const hour = 3600000;
const build = process.env.OBSERVATION_BUILD;
const logs = existsSync(file)
  ? readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map(s => JSON.parse(s))
  : [];
const start = logs[0]?.time ?? Date.now();
const log = (entry?) => {
  const record = { time: Date.now(), build, ...entry };
  appendFileSync(file, JSON.stringify(record) + '\n', { flush: true, mode: 0o600 });
  console.log(JSON.stringify(record));
};
if (process.argv[2] === 'report') {
  const days = [];
  for (let day = 0; day < 7; day++) {
    const part = logs.filter(row => row.type === 'sample' && Math.floor(row.slot / 24) === day);
    const slots = new Set(part.filter(r => r.ok).map(r => r.slot));
    days.push({
      day: day + 1,
      successful: slots.size,
      failures: part.filter(r => !r.ok).length,
      builds: [...new Set(part.map(r => r.build))],
      last: part.at(-1)
    });
  }
  const complete =
    days.every(d => d.successful === 24) && logs.some(r => r.type === 'finished' && r.time >= start + 168 * hour);
  console.log(
    JSON.stringify(
      {
        start: new Date(start),
        end: new Date(start + 168 * hour),
        boots: logs.filter(r => r.type === 'boot').length,
        days,
        complete
      },
      null,
      2
    )
  );
} else {
  const db = connect();
  log({ type: 'boot' });
  // This ledger exists only in the observation overlay. Preserve hourly evidence
  // even if the independent claim audit is unavailable. Read both totals in one snapshot.
  async function repeatClaims() {
    try {
      return (
        await db.execute(sql`select
        (select coalesce(sum(greatest(claim_no - 1, 0)), 0)::int from outbox) as total,
        coalesce(json_agg(json_build_object('time', floor(extract(epoch from at_time) * 1000), 'kind', kind)
          order by at_time, kind), '[]') as entries from observation.repeat_claims`)
      ).rows[0];
    } catch {
      return null;
    }
  }
  async function sample(slot?) {
    let cookie = '';
    let stage = 'login';
    async function call(path?, method = 'GET', data?): Promise<any> {
      const r = await fetch('http://api:3000/api/chat' + path, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Momo': 'chat', cookie },
        body: data && JSON.stringify(data),
        signal: AbortSignal.timeout(6000),
        redirect: 'error'
      });
      if (!r.ok) throw Error('unavailable');
      if (path === '/login') cookie = r.headers.get('set-cookie').split(';')[0];
      return r.status === 204 ? undefined : r.json();
    }
    try {
      await call('/login', 'POST', { user: 'synthetic-a', password: 'local-a' });
      const channels = await call('/channels');
      if (channels.available.speech || channels.available.greeting) throw Error('wrong channel');
      stage = 'send';
      await call('/memory', 'PUT', { enabled: true });
      const { id } = await call('/conversations', 'POST');
      const path = `/conversations/${id}/turns`;
      await call(path, 'POST', { client_message_id: randomUUID(), input: '我最近在找房' });
      stage = 'settle';
      let done = false;
      for (let i = 0; i < 50; i++) {
        await wait(300);
        if ((await call(path)).replies[0]?.kind === 'normal' && (await queueHealth(db)).waiting === 0) {
          done = true;
          break;
        }
      }
      if (!done) throw Error('timeout');
      await call('/logout', 'POST');
      const status = await queueHealth(db);
      const counts = (
        await db.execute(sql`select count(*)::int events,count(*) filter(where state='done')::int completed,
      count(*) filter(where claim_no>1)::int reclaimed,count(*) filter(where lease_until<=now() and state='processing')::int expired from outbox`)
      ).rows[0];
      const costs = (await db.execute(sql`select day,units from daily_usage where scope='total' order by day`)).rows;
      log({ type: 'sample', slot, ok: true, counts, costs, status, claims: await repeatClaims() });
    } catch {
      log({ type: 'sample', slot, ok: false, stage, claims: await repeatClaims() });
    }
  }
  let previous = logs.filter(r => r.type === 'sample').at(-1)?.slot ?? -1;
  while (Date.now() < start + 168 * hour) {
    const slot = Math.floor((Date.now() - start) / hour);
    if (slot > previous) {
      if (slot > previous + 1) log({ type: 'gap', from: previous + 1, to: slot - 1 });
      await sample(slot);
      previous = slot;
    }
    await wait(Math.max(1000, Math.min(hour, start + (slot + 1) * hour - Date.now())));
  }
  log({ type: 'finished', claims: await repeatClaims() });
  await db.$client.end();
}
