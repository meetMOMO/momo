const minute = 60_000;
const day = 24 * 60 * minute;
const iso = ms => new Date(ms).toISOString();
export const observedServices = ['api', 'worker', 'mock', 'postgres', 'observer'];

// A missed poll is a gap in host evidence, never proof that a service was down.
export function serviceHistory(samples, start, now, expectedBuild) {
  const end = Math.min(start + 7 * day, now);
  const days = Array.from({ length: 7 }, (_, i) => ({
    day: i + 1,
    samples: 0,
    failedInspections: 0,
    unavailable: {},
    images: {},
    buildMismatches: {},
    changes: [],
    gaps: []
  }));
  let last = start;
  const prior = new Map();
  function gap(until) {
    if (until - last < 1.5 * minute) return;
    for (let offset = last; offset < until;) {
      const index = Math.floor((offset - start) / day);
      const to = Math.min(until, start + (index + 1) * day);
      days[index].gaps.push({ from: iso(offset), to: iso(to) });
      offset = to;
    }
  }
  for (const { time, services } of samples) {
    if (!Number.isSafeInteger(time) || time < last || time > now || time >= start + 7 * day)
      throw Error('服务观测时间超出当前窗口或顺序异常');
    gap(time);
    last = time;
    const bucket = days[Math.floor((time - start) / day)];
    if (services === null) {
      bucket.failedInspections++;
      continue;
    }
    bucket.samples++;
    for (const service of observedServices) {
      const matches = services.filter(s => s.service === service);
      const state = matches.length === 1 ? matches[0] : null;
      const before = prior.get(service);
      const status = !state
        ? matches.length
          ? 'multiple'
          : 'missing'
        : state.status !== 'running'
          ? state.status
          : state.health;
      if (status !== 'healthy' && !(service === 'observer' && status === 'none'))
        bucket.unavailable[service] = (bucket.unavailable[service] ?? 0) + 1;
      const change = (kind, details) => bucket.changes.push({ time: iso(time), service, kind, ...details });
      if (before?.status !== status && (before || bucket.unavailable[service])) change(status);
      if (state) {
        const images = (bucket.images[service] ??= []);
        if (!images.includes(state.image)) images.push(state.image);
        if (expectedBuild && service !== 'postgres' && state.image !== expectedBuild)
          bucket.buildMismatches[service] = (bucket.buildMismatches[service] ?? 0) + 1;

        const previous = before?.lastKnown;
        // The first count may predate the window. Counts reset when containers are replaced.
        const same = previous && previous.id === state.id;
        const count = state.automaticRestarts;
        const priorCount = same ? previous.automaticRestarts : null;
        const recordRestart = kind =>
          change(kind, {
            previousSnapshot: same ? iso(before.at) : null,
            startedAt: state.startedAt,
            previousRestarts: priorCount,
            automaticRestarts: count,
            automaticDelta: same && count >= priorCount ? count - priorCount : null
          });
        if (previous && !same) recordRestart('recreated');
        else if (!previous && count > 0) recordRestart('restart baseline');
        else if (same && (previous.startedAt !== state.startedAt || count > priorCount)) recordRestart('restarted');
        else if (same && count < priorCount) recordRestart('restart counter reset');
        if (previous && previous.image !== state.image) change('image changed');
      }
      prior.set(service, { status, lastKnown: state ?? before?.lastKnown, at: state ? time : before?.at });
    }
  }
  gap(end);
  return { first: samples.length ? iso(samples[0].time) : null, through: samples.length ? iso(last) : null, days };
}
