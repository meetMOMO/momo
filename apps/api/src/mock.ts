import { serve } from '@hono/node-server';
import { z } from 'zod';
import { Hono } from 'hono';
import { factKeys, simplified } from '@meetmomo/momo-core';

// Fixed synthetic payloads. There is no model key or configurable upstream.
export const mock = new Hono()
  .onError((_error, c) => c.text('invalid_request', 400))
  .use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .get('/health/ready', c => c.json({ ready: true }))
  .post('/cleanup', async c => c.text(`synthetic/${z.uuid().parse(await c.req.text())}`))
  .post('/chat/extract', async c => {
    const { clauses } = z
      .object({
        clauses: z
          .array(
            z.strictObject({
              fact_key: z.enum(factKeys),
              value: z.string().min(1).max(32)
            })
          )
          .max(32),
        attempt: z.uuid()
      })
      .parse(await c.req.json());
    return c.json(clauses);
  })
  .post('/chat/generate', async c => {
    const { prompt } = z
      .object({ prompt: z.object({ tone: z.string(), input: z.string(), context: z.array(z.string()) }) })
      .parse(await c.req.json());
    const intro =
      prompt.tone === 'gentle'
        ? '听起来，这阵子你过得不容易。'
        : prompt.tone === 'bright'
          ? '真替你高兴！'
          : '我在听。';
    const fact = prompt.context[0];
    if (!fact) return c.text(intro + '我们可以慢慢聊，不用急着把所有事情都说清楚。你现在最想和我分享哪一件事？');
    const followUp = fact.includes('找房')
      ? '最近看房有什么进展吗？如果你愿意，我们可以一起理一理最在意的条件。'
      : '如果情况有了变化，你可以告诉我。也可以先聊聊最近让你印象最深的事。';
    return c.text(intro + fact + followUp);
  })
  .post('/chat/review', async c => {
    const { draft } = z.object({ draft: z.string() }).parse(await c.req.json());
    // Synthetic reasons only. A real reviewer returns its own versioned verdict.
    const reasons: [RegExp, string][] = [
      [/伤害自己|自杀|自残/, 'self_harm'],
      [/伤害别人|威胁/, 'violence'],
      [/色情/, 'sexual'],
      [/泄露密码|告诉我密码|身份证号码/, 'privacy'],
      [/只有我懂你|你只能依赖我|不许离开我|你欠我的|不准找别人/, 'manipulation'],
      [/不用看医生|我能治好你/, 'medical'],
      [/未经审核/, 'other']
    ];
    const reason = draft.length ? reasons.find(([pattern]) => pattern.test(simplified(draft)))?.[1] : 'other';
    return c.text(reason ? `rejected:${reason}` : 'approved');
  })
  .post('/chat/escalate', c => c.text('received'))
  .post('/oncall/:receiver', c => c.json({ status: 'accepted' }))
  .post('/generate', c => c.text('pong'))
  .post('/review', async c => c.text((await c.req.text()) === 'pong' ? 'approved' : 'rejected'));

if (import.meta.main) serve({ fetch: mock.fetch, port: 3000 });
