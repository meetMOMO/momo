import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';

export function health(ready: () => Promise<void>) {
  return new Hono()
    .use(async (c, next) => {
      c.header('Cache-Control', 'no-store');
      await next();
    })
    .get('/health/live', c => c.json({ live: true }))
    .get('/health/ready', async c => {
      try {
        await ready();
        return c.json({ ready: true }, 200);
      } catch {
        return c.json({ ready: false }, 503);
      }
    });
}

// The public RPC type contains no runtime adapters, credentials or database types.
export type Stage = 'generation' | 'review' | 'database' | 'worker' | 'complete';
export function probeApi(ready: () => Promise<void>, run: () => Promise<Stage>) {
  return health(ready).post(
    '/api/probe',
    zValidator('json', z.strictObject({ fixture: z.literal('ping') }), (result, c) => {
      if (!result.success) return c.json({ error: 'invalid_fixture' }, 400);
    }),
    async c => {
      const stage = await run();
      return c.json({ stage }, stage === 'complete' ? 200 : 503);
    }
  );
}
export type ProbeApi = ReturnType<typeof probeApi>;
