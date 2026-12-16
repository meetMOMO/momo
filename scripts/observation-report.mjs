const hour = 3_600_000;
const duration = 7 * 24;
const countFields = ['events', 'completed', 'reclaimed'];
const iso = time => new Date(time).toISOString();

// Calendar dates in the ledger follow the configured billing zone. Each observation day is 24h from boot.
export function observationReport(records, now = Date.now()) {
  if (records[0]?.type !== 'boot' || !Number.isSafeInteger(records[0].time))
    throw Error('没有有效起点，无法确认连续观测');
  const start = records[0].time;
  const end = start + duration * hour;
  const samples = new Map();
  const issues = [];
  let previousTime = start,
    finished;
  for (const record of records) {
    if (!Number.isSafeInteger(record.time) || record.time < previousTime || record.time > now + 1000)
      throw Error('观测记录存在时间异常');
    previousTime = record.time;
    if (record.type === 'boot') continue;
    if (record.type === 'finished') {
      if (record.time >= end) finished = record.time;
      else issues.push({ kind: 'premature end' });
      continue;
    }
    if (record.type === 'gap') {
      issues.push({ kind: 'gap', from: record.from, to: record.to });
      continue;
    }
    const { slot, build, time } = record;
    if (
      record.type !== 'sample' ||
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot >= duration ||
      Math.floor((time - start) / hour) !== slot
    ) {
      issues.push({ kind: 'invalid slot', slot });
      continue;
    }
    if (samples.has(slot)) {
      issues.push({ kind: 'duplicate', slot });
      continue;
    }
    if (!build || build === 'unknown') issues.push({ kind: 'missing build', slot });
    if (
      record.ok &&
      (!countFields.concat('expired').every(k => Number.isSafeInteger(record.counts?.[k]) && record.counts[k] >= 0) ||
        !Array.isArray(record.costs) ||
        !record.costs.length ||
        record.costs.some(c => !/^\d{4}-\d{2}-\d{2}$/.test(c.day) || !Number.isSafeInteger(c.units) || c.units < 0))
    ) {
      issues.push({ kind: 'missing metrics', slot });
      continue;
    }
    samples.set(slot, record);
  }
  const boots = records.filter(r => r.type === 'boot');
  const days = Array.from({ length: 7 }, (_, i) => {
    const from = i * 24;
    const window = Array.from({ length: 24 }, (_, j) => from + j);
    const part = window.map(slot => samples.get(slot)).filter(Boolean);
    const good = part.filter(r => r.ok === true);
    const latest = good.at(-1);
    const prior =
      from === 0 ? { counts: { events: 0, completed: 0, reclaimed: 0 }, costs: [], ok: true } : samples.get(from - 1);
    const missing = window.filter(slot => !samples.has(slot) && now >= start + (slot + 1) * hour);
    const errors = part.filter(r => !r.ok).map(r => ({ slot: r.slot, stage: r.stage, time: iso(r.time) }));
    const delta =
      latest && prior?.ok ? Object.fromEntries(countFields.map(k => [k, latest.counts[k] - prior.counts[k]])) : null;
    if (delta && Object.values(delta).some(n => n < 0)) issues.push({ kind: 'counter reset', day: i + 1 });
    const costs =
      latest && prior?.ok
        ? latest.costs
            .map(({ day, units }) => ({ day, units: units - (prior.costs.find(c => c.day === day)?.units ?? 0) }))
            .filter(c => c.units !== 0)
        : null;
    return {
      day: i + 1,
      from: iso(start + from * hour),
      to: iso(start + (from + 24) * hour),
      successful: good.length,
      failures: errors.length,
      errors,
      missing,
      builds: [...new Set(part.map(r => r.build))],
      restarts: boots
        .slice(1)
        .filter(r => Math.floor((r.time - start) / (hour * 24)) === i)
        .map(r => iso(r.time)),
      delta,
      costs,
      expiredPeak: good.length ? Math.max(...good.map(r => r.counts.expired)) : null,
      through: latest ? iso(latest.time) : null
    };
  });
  return {
    start: iso(start),
    end: iso(end),
    finished: finished ? iso(finished) : null,
    boots: boots.length,
    days,
    issues,
    complete: Boolean(finished && now >= end && issues.length === 0 && days.every(d => d.successful === 24)),
    last: records.findLast(r => r.type === 'sample')
  };
}
