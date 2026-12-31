import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { managedProblem } from '@meetmomo/momo-llm';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { lock } from '@meetmomo/momo-probe/secret';
import { Refusal } from './database.js';
import { switchText, type Send } from './notify.js';
import type { Asks, Signed } from './routes.js';

// Regions and the outside services each of them uses (MOMO-US-414, 511, 512). Whether a change is allowed is decided in
// the database. Here only the address is looked at and a new key is locked, so that nothing past this point can read it:
// not the database, not a backup, and not this program a moment later.
const uuid = z.uuid();
const reason = z.string().trim().min(2).max(200);
const code = z.string().regex(/^[A-Z]{2}$/);
const line = (max = 200) => z.string().trim().max(max);
const countries = z.array(code).max(30);
const step = z.enum(['reply', 'speech', 'hearing']);
const region = z.strictObject({
  code,
  name: line(40).min(1),
  stored_in: countries.min(1),
  computed_in: countries.min(1),
  phone: line(24).optional(),
  phone_source: line().optional(),
  phone_checked: z.iso.date().optional(),
  reason
});
const provider = z.strictObject({
  id: uuid.optional(),
  name: line(40).min(1),
  step,
  adapter: z.enum(['chat', 'minimax', 'bailian']),
  // Typed in once. Without it the one from before stays.
  key: z.string().trim().optional(),
  settings: z.strictObject({
    base_url: line(300).min(1),
    model: line(128).optional(),
    voices: z.array(line(128)).max(2).optional(),
    daily: z.number().int().optional(),
    company: line(80).optional(),
    stored_in: countries,
    computed_in: countries,
    // What the contract says, so that the notice to users can be true.
    retention: line().optional(),
    training: line().optional(),
    source: line(500).optional(),
    checked: z.iso.date().optional()
  }),
  reason
});
type Setup = {
  server: { region: string | null; lock: string | null; hosts: string[] };
  regions: { code: string; name: string; routes: { reply?: { providers: string[] } } }[];
  providers: { id: string; name: string; draft: Kept | null; live: Kept | null }[];
};
type Kept = { base_url: string; model?: string; key_tail?: string };
const list = (ids: string[] | null) => ids && `{${ids.join(',')}}`;
type Group = { send?: Send; origin?: string };
// Who writes the replies in a region, the way the group reads it.
function writer({ server, regions, providers }: Setup, place: string) {
  const route = regions.find(({ code }) => code === place)?.routes.reply;
  if (!route && place === server.region) return '服务器 .env 里的设置';
  const found = providers.find(({ id }) => id === route?.providers[0]);
  return found?.live ? `${found.name}（${found.live.model}）` : '没有，暂时不能回复';
}

export function providerRoutes(api: Hono<Signed>, ask: Asks, { send, origin }: Group = {}) {
  // Makes a change and tells the group if somebody else writes the replies from now on (MOMO-US-512): another service,
  // another model of the same one, or nobody. The change holds either way, so nothing after it may fail the request.
  async function change(c: Context<Signed>, name: string, ...values: Parameters<Asks>[2][]) {
    const before = await ask<Setup>(c, 'provider_setup');
    await ask(c, name, ...values);
    const at = new Date();
    try {
      const now = await ask<Setup>(c, 'provider_setup');
      const changes = now.regions
        .map(({ code, name }) => ({ region: `${name}（${code}）`, from: writer(before, code), to: writer(now, code) }))
        .filter(({ from, to }) => from !== to);
      if (!changes.length) return c.body(null, 204);
      if (!send) return c.json({ told: false });
      const { name: who } = await ask<{ name: string }>(c, 'me');
      await send(switchText({ changes, who, at }, origin), AbortSignal.timeout(10_000));
      return c.json({ told: true });
    } catch (error) {
      logger.warn('switch_notice_not_delivered', { error: errorCode(error) });
      return c.json({ told: false });
    }
  }

  api.get('/providers', async c => c.json(await ask(c, 'provider_setup')));
  api.post('/regions', async c => {
    const body = region.parse(await c.req.json());
    await ask(
      c,
      'save_region',
      body.code,
      body.name,
      body.stored_in,
      body.computed_in,
      body.phone || null,
      body.phone_source || null,
      body.phone_checked,
      body.reason
    );
    return c.body(null, 204);
  });
  api.post('/regions/:code/open', async c => {
    const body = z.strictObject({ open: z.boolean(), reason }).parse(await c.req.json());
    await ask(c, 'open_region', code.parse(c.req.param('code')), body.open, body.reason);
    return c.body(null, 204);
  });
  api.post('/regions/:code/:step', async c => {
    const body = z
      .strictObject({ providers: z.array(uuid).max(5).nullable(), shown: z.array(uuid).max(5).nullable(), reason })
      .parse(await c.req.json());
    return change(
      c,
      'set_route',
      code.parse(c.req.param('code')),
      step.parse(c.req.param('step')),
      list(body.providers),
      list(body.shown),
      body.reason
    );
  });

  api.post('/providers', async c => {
    const { id, name, step, adapter, key, settings, reason } = provider.parse(await c.req.json());
    const { server, providers } = await ask<Setup>(c, 'provider_setup');
    const base_url = settings.base_url.replace(/\/+$/, '');
    const problem = managedProblem(
      { step, adapter, baseUrl: base_url, model: settings.model, voices: settings.voices, daily: settings.daily },
      server.hosts
    );
    if (problem) throw new Refusal(400, problem);
    const owner = new URL(base_url).origin;
    const sealed: Record<string, string> = {};
    if (key) {
      if (!/^[\x21-\x7e]{8,512}$/.test(key)) throw new Refusal(400, 'key');
      if (!server.lock) throw new Refusal(409, 'lock_missing');
      sealed.sealed = lock(server.lock, key, owner);
      sealed.key_tail = key.slice(-4);
      sealed.key_at = new Date().toISOString();
    } else {
      const found = providers.find(provider => provider.id === id);
      const before = found?.draft ?? found?.live;
      // The kept key belongs to the address it was typed in for. Whoever moves it has to have it.
      if (before?.key_tail && new URL(before.base_url).origin !== owner) throw new Refusal(400, 'key_again');
    }
    const saved = await ask<string>(
      c,
      'save_provider',
      id,
      name,
      step,
      adapter,
      JSON.stringify({ ...settings, base_url, ...sealed }),
      reason
    );
    return c.json({ id: saved }, id ? 200 : 201);
  });
  api.post('/providers/:id/check', async c =>
    c.json({ check: await ask<string>(c, 'check_provider', uuid.parse(c.req.param('id'))) }, 202)
  );
  for (const [path, name] of Object.entries({
    enable: 'enable_provider',
    disable: 'disable_provider',
    remove: 'remove_provider'
  }))
    api.post(`/providers/:id/${path}`, async c => {
      const { reason: why } = z.strictObject({ reason }).parse(await c.req.json());
      return change(c, name, uuid.parse(c.req.param('id')), why);
    });
}
