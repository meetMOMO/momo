import { createHash, createPrivateKey, type webcrypto } from 'node:crypto';
import { decode, sign, verify } from 'hono/jwt';
import type { appleStatement } from '@meetmomo/momo-contract';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import type { z } from 'zod';
import { Denied } from './store.js';

// Sign in with Apple (MOMO-US-615). Apple signs who somebody is, for this app only. The server checks that statement
// itself and keeps the number Apple gave the person and no more. Name and mail address are never asked for.
const issuer = 'https://appleid.apple.com';
// The iPhone app's name with Apple. The same as `bundleIdentifier` in apps/mobile/app.config.ts.
export const appleApp = 'com.meetmomo.momo';
// A statement is good for one login right after it was given, however long Apple says it lasts. The few minutes ahead
// are for a clock that is off.
const freshMs = 10 * 60_000;
const aheadMs = 2 * 60_000;
// Apple changes its keys now and then. One it took back must not stay good here for longer than this.
const keysLastMs = 6 * 3_600_000;
// Anyone can send a statement that names a key nobody has. That must not make the server ask Apple every time.
const askAgainMs = 60_000;
const answerMs = 5_000;

export type AppleSettings = { team: string; keyId: string; key: string };
export type AppleStatement = z.output<typeof appleStatement>;
type Key = webcrypto.JsonWebKey & { kid: string };
export type Apple = ReturnType<typeof appleAccounts>;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

// The key as Apple hands it out: a .p8 file. Its first and last line may be missing, and `\n` may stand for a new line,
// because a line of an .env file holds no others.
export function readAppleKey(text: string) {
  const body = text.replace(/\\n|\s/g, '').replace(/-+(?:BEGIN|END)PRIVATEKEY-+/g, '');
  const key = createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' });
  if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error('not a key of Apple’s kind');
  return key.export({ format: 'jwk' });
}

export function appleAccounts(
  { team, keyId, key }: AppleSettings,
  { fetch = globalThis.fetch, now = Date.now }: { fetch?: typeof globalThis.fetch; now?: () => number } = {}
) {
  const own = { ...readAppleKey(key), alg: 'ES256', kid: keyId } as Key;
  const ask = (path: string, init: RequestInit = {}, signal = AbortSignal.timeout(answerMs)) =>
    fetch(issuer + path, { ...init, redirect: 'error', signal });

  let keys: { at: number; asked: number; known: Map<string, Key> } = {
    at: -Infinity,
    asked: -Infinity,
    known: new Map()
  };
  let asking: Promise<void> | undefined;
  async function load() {
    keys = { ...keys, asked: now() };
    const response = await ask('/auth/keys');
    if (!response.ok) throw new Error('apple keys');
    const { keys: given } = (await response.json()) as { keys?: Key[] };
    const usable = (given ?? []).filter(({ kid, kty, n, e }) => typeof kid === 'string' && kty === 'RSA' && n && e);
    if (!usable.length) throw new Error('apple keys');
    // Only what the check needs. Whatever else Apple says about a key could make the import refuse it.
    const known = usable.map(({ kid, kty, n, e }) => [kid, { kid, kty, n, e }] as const);
    keys = { at: now(), asked: keys.asked, known: new Map(known) };
  }
  async function keyOf(kid: string) {
    const old = now() - keys.at > keysLastMs;
    if (old || (!keys.known.has(kid) && now() - keys.asked > askAgainMs)) {
      try {
        await (asking ??= load().finally(() => (asking = undefined)));
      } catch (error) {
        logger.warn('apple_keys_unavailable', { error: errorCode(error) });
        // Without current keys nobody can be checked, and that is no fault of whoever wants to log in.
        throw new Denied(503);
      }
    }
    return keys.known.get(kid);
  }

  // Which statements already opened a login. Kept as long as they could be shown again, and forgotten in a restart. So
  // one that was signed before this process started does not count. The phone then asks Apple for another.
  const spent = new Map<string, number>();
  const since = Math.floor(now() / 1000);

  // Who Apple says it is. Anything that does not fit reads the same.
  async function whoIs({ token, nonce }: AppleStatement) {
    let kid: unknown;
    try {
      kid = decode(token).header.kid;
    } catch {
      throw new Denied(401);
    }
    const known = typeof kid === 'string' ? await keyOf(kid) : undefined;
    if (!known) throw new Denied(401);
    // Its own clock is not asked: this one can be a little off. Both times are looked at below.
    const claims = await verify(token, known, { alg: 'RS256', iss: issuer, aud: appleApp, iat: false }).catch(() => {
      throw new Denied(401);
    });
    const { sub, iat, exp } = claims;
    const age = typeof iat === 'number' && iat >= since ? now() - iat * 1000 : NaN;
    if (
      typeof sub !== 'string' ||
      !sub ||
      typeof exp !== 'number' ||
      !(age <= freshMs && age >= -aheadMs) ||
      claims.nonce !== sha256(nonce) ||
      spent.has(sha256(nonce))
    )
      throw new Denied(401);
    return sub;
  }
  // One statement opens one login, also when it is shown twice at once. Asked right before that, so that a typing error in
  // the form costs nothing.
  function spend({ nonce }: AppleStatement) {
    const at = now();
    for (const [used, until] of spent) {
      if (until > at) break;
      spent.delete(used);
    }
    const used = sha256(nonce);
    if (spent.has(used)) throw new Denied(401);
    spent.set(used, at + freshMs + aheadMs);
  }

  // Proves to Apple that it is us. Good for the two questions of one deletion.
  const proof = () => {
    const at = Math.floor(now() / 1000);
    return sign({ iss: team, iat: at, exp: at + 300, aud: issuer, sub: appleApp }, own, 'ES256');
  };
  // After an account is gone, Apple's list of apps should not go on naming Momo. The code comes from the phone, given
  // for this. No token of Apple's is kept for it. `owner`: whose account it was, because the phone may meanwhile
  // belong to another Apple account.
  async function end(code: string, owner: string) {
    const signal = AbortSignal.timeout(answerMs);
    let status: number | undefined;
    try {
      const form = (fields: Record<string, string>) => ({ method: 'POST', body: new URLSearchParams(fields) });
      const us = { client_id: appleApp, client_secret: await proof() };
      const exchanged = await ask('/auth/token', form({ ...us, grant_type: 'authorization_code', code }), signal);
      status = exchanged.status;
      if (!exchanged.ok) throw new Error('apple token');
      const { refresh_token: token, id_token: statement } = (await exchanged.json()) as Record<string, unknown>;
      if (typeof token !== 'string' || typeof statement !== 'string') throw new Error('apple token');
      // Straight from Apple over an encrypted line, so its signature says nothing new.
      if (decode(statement).payload.sub !== owner) return false;
      const ended = await ask('/auth/revoke', form({ ...us, token, token_type_hint: 'refresh_token' }), signal);
      status = ended.status;
      if (!ended.ok) throw new Error('apple revoke');
      return true;
    } catch (error) {
      logger.warn('apple_revoke_failed', { status, error: errorCode(error) });
      return false;
    }
  }
  return { whoIs, spend, end };
}
