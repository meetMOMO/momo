import { serve } from '@hono/node-server';
import { Hono } from 'hono';

// Fixed synthetic payloads. There is no model key or configurable upstream.
export const mock = new Hono()
  .get('/health/ready', c => c.json({ ready: true }))
  .post('/generate', c => c.text('pong'))
  .post('/review', async c => c.text((await c.req.text()) === 'pong' ? 'approved' : 'rejected'));

if (import.meta.main) serve({ fetch: mock.fetch, port: 3000 });
