import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { z } from 'zod';
import {
  apiBase,
  apiErrors,
  appHeader,
  older,
  operations,
  parseApp,
  phoneLogin,
  type ApiError,
  type AppPlatform,
  type Operation
} from '@meetmomo/momo-contract/api';
import { accessErrors, appleErrors, passwordErrors, type RegisterError } from '@meetmomo/momo-contract';
import { voicePath } from '@meetmomo/momo-contract/voice';
import { sql, type Database } from '@meetmomo/momo-database';

// /api/v1 for phones (MOMO-US-602). It serves exactly the published list and leaves the work to the handlers the page
// uses. What it adds: the app's version, a token as the only way in, and error codes that say whether to try again.
export type Minimum = (platform: AppPlatform) => Promise<string | undefined>;

// The operator changes this without a deployment, so it is read again after a few seconds.
export function minimumVersions(db: Database, maxAgeMs = 10_000): Minimum {
  let known: { at: number; rows: Promise<Map<string, string>> } | undefined;
  return async platform => {
    if (!known || performance.now() - known.at > maxAgeMs)
      known = {
        at: performance.now(),
        rows: db
          .execute<{ platform: string; minimum: string }>(sql`select platform,minimum from app_versions`)
          .then(({ rows }) => new Map(rows.map(row => [row.platform, row.minimum])))
      };
    try {
      return (await known.rows).get(platform);
    } catch (error) {
      known = undefined;
      throw error;
    }
  };
}

export const fail = (code: ApiError): Response =>
  Response.json(
    { error: code, retry: apiErrors[code].retry },
    { status: apiErrors[code].status, headers: { 'Cache-Control': 'private, no-store' } }
  );
const usual: Partial<Record<number, ApiError>> = {
  400: 'invalid_request',
  401: 'signed_out',
  404: 'not_found',
  409: 'changed',
  410: 'removed',
  413: 'too_long',
  429: 'too_many'
};
// Why nobody was signed up, in the words of this interface (MOMO-US-615).
const unregistered: Record<RegisterError, ApiError> = {
  closed: 'registration_closed',
  invitation: 'invitation_refused',
  adults_only: 'adults_only',
  notice_changed: 'notice_changed'
};
const reasons = new Map<unknown, ApiError>([
  ...[...accessErrors, ...appleErrors, ...passwordErrors].map(reason => [reason, reason] as const),
  ...(Object.entries(unregistered) as [RegisterError, ApiError][])
]);
// These start a login, so the server has to know which phone it is.
const entrances = new Set(['login', 'register', 'apple_login', 'apple_register', 'handoff_login']);
const tooLong = (error: z.ZodError) =>
  error.issues.some(issue => issue.code === 'too_big' && issue.origin === 'string' && issue.path.length > 0);

// Every request and every call names the app. Too old a one is told so before anything else.
export async function outdated(header: string | undefined, minimum: Minimum) {
  const caller = parseApp(header);
  if (!caller) return 'invalid_request';
  const least = await minimum(caller.platform);
  return least && older(caller.version, least) ? 'app_outdated' : undefined;
}

type Chat = { fetch(request: Request): Response | Promise<Response> };
export function phoneRoutes(chat: Chat, minimum: Minimum, voice?: MiddlewareHandler) {
  const app = new Hono<{ Variables: { platform: AppPlatform } }>();
  app.onError(() => fail('busy'));
  // First, because it says itself why it does not connect. A plain request goes on and finds nothing (MOMO-US-605).
  if (voice) app.get(voicePath, voice);
  app.use('*', async (c, next) => {
    const problem = await outdated(c.req.header(appHeader), minimum);
    if (problem) return fail(problem);
    c.set('platform', parseApp(c.req.header(appHeader))!.platform);
    return next();
  });
  // A recording has its own limit further in.
  app.use('*', (c, next) => (c.req.path === `${apiBase}/transcribe` ? next() : small(c, next)));
  for (const operation of operations)
    app.on(operation.method.toUpperCase(), operation.path, c => forward(chat, operation, c.get('platform'), c.req.raw));
  app.all('*', () => fail('not_found'));
  return app;
}
const small = bodyLimit({ maxSize: 64 * 1024, onError: c => refuseUpload(c.req.raw) });
// An answer before the upload is over closes the connection, and the app would see a broken network instead of the
// reason. So the rest is read and thrown away, up to a little more than the proxy lets through.
async function refuseUpload(request: Request, reason: ApiError = 'too_long') {
  const { body } = request;
  if (body && !body.locked) {
    const reader = body.getReader();
    try {
      for (let size = 0; size < 8 * 1024 * 1024;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
      }
    } catch {
      // Whoever sent it is gone.
    }
  }
  return fail(reason);
}

async function forward(chat: Chat, operation: Operation, platform: AppPlatform, request: Request) {
  // Nothing else of the request counts. A cookie in particular opens nothing here.
  const headers = new Headers({ 'X-Momo': 'chat' });
  for (const name of ['Authorization', 'Content-Type', 'Content-Length', 'Accept-Encoding', 'X-Forwarded-For']) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  if (!operation.open && !headers.has('Authorization')) return fail('signed_out');
  const recording = operation.id === 'transcribe' ? request.body : null;
  let body: string | undefined;
  if (operation.body) {
    const parsed = operation.body.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return fail(tooLong(parsed.error) ? 'too_long' : 'invalid_request');
    let data = parsed.data;
    if (entrances.has(operation.id)) {
      const { clientName, ...rest } = data as Pick<z.output<typeof phoneLogin>, 'clientName'>;
      data = { ...rest, app: { type: platform, ...(clientName ? { name: clientName } : {}) } };
    }
    body = JSON.stringify(data);
    headers.delete('Content-Length');
  }
  const { pathname, search } = new URL(request.url);
  const response = await chat.fetch(
    new Request(new URL(pathname.slice(apiBase.length) + search, 'http://phone'), {
      method: request.method,
      headers,
      body: recording ?? body,
      signal: request.signal,
      ...(recording ? { duplex: 'half' } : {})
    })
  );
  if (response.status < 400) {
    response.headers.delete('Set-Cookie');
    return response;
  }
  // The reasons an app has to tell apart from everything else that is refused.
  const limited = recording && response.status === 429;
  if (response.status === 403 || response.status === 400 || limited) {
    const { error } = (await response.json().catch(() => ({}))) as { error?: unknown };
    // Too many recordings at once, refused before the first byte is read. Today's limit is another matter.
    if (limited && error === 'busy') return refuseUpload(request, 'busy');
    const known = reasons.get(error);
    if (known) return fail(known);
  } else await response.body?.cancel();
  if (response.status === 413) return refuseUpload(request);
  return fail(operation.means?.[response.status] ?? usual[response.status] ?? 'busy');
}
