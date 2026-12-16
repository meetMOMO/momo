const hour = 3_600_000;
const duration = 7 * 24;
const countFields = ['events', 'completed', 'reclaimed'];
const iso = time => new Date(time).toISOString();
// Pin the isolated observer's syntheticBudget timezone independently of the host clock.
const billingZone = 'Asia/Shanghai';
const billingDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: billingZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format;

export function observationProject(batch) {
  if (batch === undefined) return 'ember-observation';
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(batch)) throw Error('批次名限 1–40 位小写字母、数字及中划线，首位不能为中划线');
  return `ember-observation-${batch}`;
}

export function checkResume(report, build) {
  if (report.build !== build || report.issues.some(r => r.kind === 'mixed builds' || r.kind === 'missing build'))
    throw Error('已有观测构建与当前镜像不一致或无法确认，需用新批次单独记录');
  if (report.finished) throw Error('本批次已经结束，需用新批次单独记录');
}

// Only a new unpinned batch may select the development tag. Never pass an
// arbitrary image name from a saved record or the caller to Compose.
export function observationBuild(expected, previous) {
  if (expected === undefined && !previous) return undefined;
  const build = expected === undefined ? previous.build : expected;
  if (typeof build !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(build)) throw Error('观测批次需要完整的本地镜像编号');
  if (previous) checkResume(previous, build);
  return build;
}

// An event can be claimed more than twice. Only the transition log can distinguish
// a queued retry from a processing lease that expired between settled samples.
function repeatClaimHistory(snapshots, start, end) {
  const unavailable = status => ({ status, through: null, days: [] });
  const latest = snapshots.findLast(r => r.claims != null);
  if (!latest) return unavailable('unavailable');
  let entries = [];
  for (const { time, claims, counts } of snapshots) {
    if (claims == null) continue;
    const next = claims.entries;
    if (
      !Array.isArray(next) ||
      next.length !== claims.total ||
      next.length < counts?.reclaimed ||
      entries.some((e, i) => e.time !== next[i]?.time || e.kind !== next[i]?.kind) ||
      next.some(
        e =>
          !Number.isSafeInteger(e?.time) ||
          e.time < start ||
          e.time > time ||
          !['expiredLease', 'requeued', 'unknown'].includes(e.kind)
      )
    )
      return unavailable('inconsistent');
    entries = next;
  }
  if (snapshots.some(r => r.time <= latest.time && r.counts?.reclaimed > entries.filter(e => e.time <= r.time).length))
    return unavailable('inconsistent');
  const partial = latest !== snapshots.at(-1);
  const through = Math.min(latest.time, end);
  const days = Array.from({ length: 7 }, (_, i) => {
    const from = start + i * 24 * hour;
    const to = from + 24 * hour;
    if (from > through || (partial && to > through)) return null;
    const counts = { expiredLease: 0, requeued: 0, unknown: 0 };
    for (const entry of entries) if (entry.time >= from && entry.time < to) counts[entry.kind]++;
    return counts;
  });
  return { status: partial ? 'partial' : 'recorded', through: iso(through), days };
}

// Calendar dates in the ledger follow the configured billing zone. Each observation day is 24h from boot.
export function observationReport(records, now = Date.now()) {
  if (records[0]?.type !== 'boot' || !Number.isSafeInteger(records[0].time))
    throw Error('没有有效起点，无法确认连续观测');
  const start = records[0].time;
  const end = start + duration * hour;
  const samples = new Map();
  const issues = [];
  const initialBuild = records[0].build ?? records.find(r => r.type === 'sample')?.build;
  const builds = new Set(records.map(r => r.build).filter(Boolean));
  if (builds.size > 1) issues.push({ kind: 'mixed builds', builds: [...builds] });
  const billed = new Map();
  let previousTime = start,
    finished,
    priorCounts;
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
    if (typeof build !== 'string' || !build.trim() || build === 'unknown') issues.push({ kind: 'missing build', slot });
    if (typeof record.ok !== 'boolean') {
      issues.push({ kind: 'invalid outcome', slot });
      continue;
    }
    if (
      record.ok &&
      (!countFields.concat('expired').every(k => Number.isSafeInteger(record.counts?.[k]) && record.counts[k] >= 0) ||
        !Array.isArray(record.costs) ||
        !record.costs.length ||
        record.costs.some(c => !/^\d{4}-\d{2}-\d{2}$/.test(c?.day) || !Number.isSafeInteger(c.units) || c.units < 0))
    ) {
      issues.push({ kind: 'missing metrics', slot });
      continue;
    }
    if (record.ok === true) {
      // The isolated observer reads the full cumulative ledger after settlement. A later
      // snapshot cannot repair evidence lost at a previous budget-day boundary.
      const costs = new Map(record.costs.map(({ day, units }) => [day, units]));
      if (costs.size !== record.costs.length) issues.push({ kind: 'duplicate billing day', slot });
      for (const [day, units] of billed) {
        if (!costs.has(day)) issues.push({ kind: 'missing billing day', slot, day });
        else if (costs.get(day) < units) issues.push({ kind: 'billing counter reset', slot, day });
      }
      // The synthetic send incurs charges between slot opening and sample completion.
      // A midnight crossing may charge both dates. A failed or missing preceding
      // sample can leave other charges in the delta that we cannot attribute.
      const validDays = new Set([billingDay(start + slot * hour), billingDay(time)]);
      const increases = [...costs].filter(([day, units]) => units > (billed.get(day) ?? 0));
      if (
        !increases.some(([day]) => validDays.has(day)) ||
        ((slot === 0 || samples.get(slot - 1)?.ok) && increases.some(([day]) => !validDays.has(day)))
      )
        issues.push({ kind: 'billing date mismatch', slot });
      for (const [day, units] of costs) billed.set(day, Math.max(units, billed.get(day) ?? 0));
      if (priorCounts && countFields.some(key => priorCounts[key] > record.counts[key]))
        issues.push({ kind: 'counter reset', slot });
      if (record.counts.completed > record.counts.events || record.counts.reclaimed > record.counts.events)
        issues.push({ kind: 'inconsistent event counts', slot });
      priorCounts = record.counts;
    }
    samples.set(slot, record);
  }
  const boots = records.filter(r => r.type === 'boot');
  const { days: claimsByDay, ...claimHistory } = repeatClaimHistory(
    [...samples.values(), ...records.filter(r => r.type === 'finished' && r.time >= end)],
    start,
    end
  );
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
    // The previous day's last sample is the baseline for both ledgers. An
    // invalid baseline only affects the counters it measures.
    const affected = issues.filter(issue => issue.slot >= from - 1 && issue.slot < from + 24);
    const countsReliable = !affected.some(issue => ['counter reset', 'inconsistent event counts'].includes(issue.kind));
    const delta =
      latest && prior?.ok && countsReliable
        ? Object.fromEntries(countFields.map(k => [k, latest.counts[k] - prior.counts[k]]))
        : null;
    // A visible reply and an empty waiting queue can coexist with a failed job.
    // Keep each observation even when the worker catches up later that day.
    const unsettled = good
      .filter(({ counts, status }) => counts.completed < counts.events || status?.failed > 0 || status?.waiting > 0)
      .map(({ slot, counts, status }) => ({
        slot,
        events: counts.events,
        completed: counts.completed,
        failed: status?.failed ?? null,
        waiting: status?.waiting ?? null
      }));
    const billingReliable = !affected.some(issue => issue.kind.includes('billing'));
    const costs =
      latest && prior?.ok && billingReliable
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
      unsettled,
      costs,
      repeatClaims: claimsByDay[i] ?? null,
      expiredPeak: good.length ? Math.max(...good.map(r => r.counts.expired)) : null,
      through: latest ? iso(latest.time) : null
    };
  });
  // The first sample is taken immediately. Completed samples are not elapsed hours.
  const elapsed = Math.max(0, Math.min(now, end) - start);
  return {
    window: {
      asOf: iso(now),
      elapsedSeconds: Math.floor(elapsed / 1000),
      remainingSeconds: Math.ceil((duration * hour - elapsed) / 1000),
      totalHours: duration,
      successfulSamples: days.reduce((n, d) => n + d.successful, 0),
      failedSamples: days.reduce((n, d) => n + d.failures, 0),
      missedSamples: days.reduce((n, d) => n + d.missing.length, 0)
    },
    billingZone,
    claimHistory,
    build: initialBuild,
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
