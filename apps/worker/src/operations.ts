import {
  connect,
  alerts,
  intentAlerts,
  intentHealth,
  intentLimitsFrom,
  latencyAlerts,
  latencyHealth,
  latencyLimitsFrom,
  limitsFrom,
  queueHealth,
  replay,
  screeningAlerts,
  screeningHealth,
  sql
} from '@meetmomo/momo-database';
// Trusted operator entry point. Neither the queue nor its replay switch is exposed over HTTP.
const db = connect();
try {
  const [command, id] = process.argv.slice(2);
  if (command === 'status') {
    const stats = await queueHealth(db);
    const failed = await db.execute(
      sql`select id,operation,attempts,error_code from outbox where state='failed' order by received_at limit 100`
    );
    const limits = limitsFrom();
    const screening = await screeningHealth(db, limits.windowSeconds);
    const intent = await intentHealth(db);
    const latencyLimits = latencyLimitsFrom();
    const latency = await latencyHealth(db, latencyLimits.windowSeconds);
    console.log(
      JSON.stringify({
        stats,
        screening,
        intent,
        latency,
        alerts: [
          ...alerts(stats),
          ...screeningAlerts(screening, limits),
          ...intentAlerts(intent, intentLimitsFrom()),
          ...latencyAlerts(latency, latencyLimits)
        ],
        failed: failed.rows
      })
    );
  } else if (command === 'replay' && id && /^[0-9a-f-]{36}$/.test(id)) {
    if (!(await replay(db, id))) throw new Error('job is not eligible for replay');
    console.log('queued');
  } else throw new Error('expected status or replay <job-id>');
} finally {
  await db.$client.end();
}
