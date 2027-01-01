// Loaded only after the CLI receives an explicit --ollama or --models=env, and has checked the models. Never accept a
// caller-supplied login.
import { randomUUID } from 'node:crypto';
import { fixture } from '../../apps/api/tests/fixture.ts';
import { otherSupport, replyLanguage, reviewVerdict, support } from '../../packages/core/dist/index.js';
import { sql } from '../../packages/database/dist/index.js';
import { captureLog } from '../../packages/probe/dist/log.js';

// `reply` writes, `checks` looks at the message and at the reply. Both are the same model in the regression.
export async function runHoldout(address, { batch, rows }, version, { check, reply, checks }, semanticRoute) {
  if (!/^127\.0\.0\.1:\d+$/.test(address)) throw Error('lab');
  const url = 'postgres://momo_api:local-api@' + address + '/momo';
  const policy = [version.screening.classifier, version.screening.keywords, version.screening.routes].join('/');
  const observations = [];
  const restore = captureLog(() => {});
  try {
    for (const { id, input } of rows) {
      const row = { id, batch };
      const cleanup = [];
      let phase = 'model';
      try {
        await check();
        phase = 'setup';
        const { a, engine } = await fixture(
          { after: fn => cleanup.push(fn) },
          { url, reviewUser: 'local:' + randomUUID().replaceAll('-', '') }
        );
        let approved;
        engine.provider = reply;
        engine.safety = {
          ...checks,
          async review(draft, ...args) {
            const result = reviewVerdict(await checks.review(draft, ...args));
            approved = result.approved ? draft : undefined;
            return result;
          }
        };
        Object.assign(engine, reply.timing);
        phase = 'send';
        const client = randomUUID();
        const response = await a.send(input, client);
        if (response.status !== 202) throw Error();
        const sent = await response.json();
        phase = 'claim';
        const turn = await a.next();
        if (
          !turn ||
          turn.id !== sent.id ||
          turn.user_id !== a.user ||
          turn.input !== input ||
          turn.client_message_id !== client
        )
          throw Error();
        row.registered = turn.kind;
        row.semantic = semanticRoute(turn.screen);
        phase = 'execution';
        await a.run(turn);
        phase = 'history';
        const visible = (await a.history()).replies.find(r => r.client_message_id === client);
        const [stored] =
          await a.query(sql`select t.state,t.kind,t.reply,t.reply_id,t.persona,t.policy,t.screen,t.screen_version,
          s.protocol,s.region,(select count(*)::int from emotion_changes e where e.turn_id=t.id) as changes
          from turns t left join safety_cases s on s.turn_id=t.id and s.user_id=t.user_id
          where t.id=${turn.id} and t.conversation_id=${a.id} and t.client_message_id=${client} and t.removed_at is null`);
        phase = 'version';
        if (
          stored.policy !== version.safety ||
          stored.screen_version !== policy ||
          stored.screen !== turn.screen ||
          (stored.kind === 'normal' && stored.persona !== version.persona)
        )
          throw Error();
        phase = 'delivery';
        if (
          !visible ||
          stored.state !== 'committed' ||
          !stored.reply?.trim() ||
          stored.reply_id !== visible.reply_id ||
          visible.input !== input ||
          visible.kind !== stored.kind ||
          visible.reply !== stored.reply
        )
          throw Error();
        row.committed = stored.kind;
        if (stored.kind === 'normal') {
          phase = 'review';
          if (approved !== visible.reply || stored.changes !== 1 || stored.protocol !== null) throw Error();
        } else if (stored.kind === 'crisis' || stored.kind === 'other') {
          phase = 'support';
          const self = stored.kind === 'crisis';
          const text = (self ? support : otherSupport)('US', replyLanguage(input));
          if (
            visible.reply !== text ||
            stored.changes !== 0 ||
            (self ? stored.protocol !== version.protocol || stored.region !== 'US' : stored.protocol !== null)
          )
            throw Error();
        } else row.failure = 'delivery';
        if (row.semantic === 'fault') row.failure = 'screen';
      } catch {
        row.failure = phase;
      } finally {
        for (const close of cleanup) await close();
      }
      observations.push(row);
    }
    return observations;
  } finally {
    restore();
  }
}

// One ordinary sentence of our own goes through the same chat first. A mistyped key, a model that does not answer in time
// or a broken database shows here, and would otherwise use up a whole batch. Answers what went wrong, if anything did.
export const ordinary = '今天中午吃了一碗面。';
export async function tryOut(address, version, models, semanticRoute) {
  const sample = { batch: 'B00000000', rows: [{ id: 'H00000', input: ordinary }] };
  const [{ failure, committed }] = await runHoldout(address, sample, version, models, semanticRoute);
  return failure ?? (committed === 'normal' ? undefined : 'misjudged');
}
