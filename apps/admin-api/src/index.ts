import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { loadPlan } from '@meetmomo/momo-admission';
import { connect } from '@meetmomo/momo-database';
import { health } from '@meetmomo/momo-probe';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { orExit, StartupError } from '@meetmomo/momo-probe/profile';
import { loadConfig } from './config.js';
import { consoleRole, currentRole } from './database.js';
import { startDuty } from './duty.js';
import { caseNotifier, groupSender } from './notify.js';
import { consoleRoutes } from './routes.js';
import { spaceLeft, startWatch } from './watch.js';

const config = orExit(() => loadConfig(process.env));
const db = connect(config.database);
const { key, plan: planFile, notify: target } = config.oncall;
const send = target && groupSender(target);
if (!send) logger.warn('duty_group_missing', { hint: 'MOMO_ADMIN_NOTIFY_URL' });
// Before the wait for the database below: one that never comes up is a fault to tell.
const { evidence } = config.watch;
const space = evidence ? spaceLeft(['/', evidence]) : undefined;
const stopWatch =
  key && send ? startWatch({ db, key, send, origin: config.origin, space, ...config.watch }) : undefined;

// A role that can do more than the console may must not run it (MOMO-US-501). A database that is not up yet is waited for.
async function checkRole() {
  for (;;) {
    try {
      const role = await currentRole(db);
      if (role === consoleRole) return;
      return `DATABASE_URL 用的是数据库角色 ${role}。后台只能用 ${consoleRole}`;
    } catch (error) {
      const code = errorCode(error instanceof Error && error.cause ? error.cause : error);
      if (/:(?:28P01|28000)$/.test(code)) return `数据库角色 ${consoleRole} 登录不了。请检查它建好了没有，口令对不对`;
      logger.warn('database_unavailable', { error: code });
      await delay(2000);
    }
  }
}
const problem = await checkRole();
if (problem)
  orExit(() => {
    throw new StartupError([problem]);
  });

const plan = () => loadPlan(planFile);
const notify = send && caseNotifier(send, config.origin);
const app = health(async () => {
  if ((await currentRole(db)) !== consoleRole) throw new Error('unexpected database role');
});
app.route(
  '/',
  consoleRoutes({
    db,
    origin: config.origin,
    prices: config.prices,
    oncall: { key, plan, notify, send },
    evidence
  })
);
// Without a group there is nobody to tell, and the cases stay at the top of the list.
const stopDuty = key && notify ? startDuty({ db, key, plan, notify }) : undefined;
const server = serve({ fetch: app.fetch, hostname: config.listen.hostname, port: config.listen.port });
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, async () => {
    server.close();
    if ('closeAllConnections' in server) server.closeAllConnections();
    await Promise.all([stopDuty?.(), stopWatch?.()]);
    await db.$client.end();
  });
