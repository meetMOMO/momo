// MOMO-US-012 · the weekly count of reply feedback for the evaluation owner. Counts by category and by build, model,
// persona and rule version, over the replies delivered in the period. No text, no account and no reply id.
//   DATABASE_URL=<worker role url> node scripts/feedback-weekly.mjs [--from <date>] [--samples]
// --from names the first day (Asia/Shanghai, YYYY-MM-DD) of a seven-day period. Without it the period is the seven
// days before now. --samples adds the notes users agreed to share, already redacted: the owner must read each one
// before it goes into any set, because redacted does not mean anonymous.
import { pathToFileURL } from 'node:url';
import { root } from './workspace.mjs';

const day = 86400000;
// The period is half-open [from, to). A date means midnight in Shanghai (UTC+8, no daylight saving).
export function period(from, now = new Date()) {
  if (from === undefined) return { from: new Date(now.getTime() - 7 * day), to: now };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw Error('--from 需要 YYYY-MM-DD');
  const start = new Date(`${from}T00:00:00+08:00`);
  // Both an impossible date and a date the engine would roll over (31 February) are refused.
  if (Number.isNaN(start.getTime()) || new Date(start.getTime() + 8 * 3600000).toISOString().slice(0, 10) !== from)
    throw Error('--from 不是有效日期');
  return { from: start, to: new Date(start.getTime() + 7 * day) };
}

// Rates are computed here, not stored: the denominator is the normal replies delivered under the same version.
export function report(week) {
  const rate = (count, total) => (total ? Number((count / total).toFixed(4)) : null);
  const rows = week.versions.map(row => ({
    ...row,
    rates: Object.fromEntries(
      Object.entries(row.categories).map(([name, count]) => [name, rate(count, row.delivered)])
    ),
    appealRate: rate(row.appeals, row.notices)
  }));
  return { ...week, versions: rows };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const from = args.includes('--from') ? args[args.indexOf('--from') + 1] : undefined;
  const unknown = args.filter((arg, i) => !['--from', '--samples'].includes(arg) && args[i - 1] !== '--from');
  if (unknown.length || !process.env.DATABASE_URL)
    throw Error('node scripts/feedback-weekly.mjs [--from YYYY-MM-DD] [--samples]，需要 DATABASE_URL');
  const { connect, feedbackSamples, feedbackWeek } = await import(`${root}/packages/database/dist/index.js`);
  const db = connect(process.env.DATABASE_URL, 1);
  try {
    const { from: start, to } = period(from);
    const week = report(await feedbackWeek(db, start, to));
    const out = args.includes('--samples')
      ? { ...week, samples: await feedbackSamples(db, start, to), review: '每条说明须经人工阅读后才能进入任何集合' }
      : week;
    console.log(JSON.stringify(out, null, 2));
  } finally {
    await db.$client.end();
  }
}
