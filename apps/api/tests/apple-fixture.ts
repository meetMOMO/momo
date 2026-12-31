import { createHash, generateKeyPairSync, randomUUID, type KeyObject } from 'node:crypto';
import { sign, verify } from 'hono/jwt';

// Apple as far as Momo talks to it (MOMO-US-615). Nothing here reaches the real one.
const issuer = 'https://appleid.apple.com';
export const nonceOf = () => randomUUID() + randomUUID();
export const hashOf = (nonce: string) => createHash('sha256').update(nonce).digest('hex');
const jwkOf = (key: KeyObject, kid: string, alg: string) => ({
  ...key.export({ format: 'jwk' }),
  kid,
  alg,
  use: 'sig'
});

export function fakeApple(now: () => number = Date.now) {
  const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
  const own = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const signers = new Map([['first', pair()]]);
  const withdrawn = new Set<string>();
  const settings = {
    team: 'TEAM123456',
    keyId: 'KEY1234567',
    key: own.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string
  };
  const asked: string[] = [];
  // Who gave which code, and which tokens still count.
  const codes = new Map<string, string>();
  const tokens = new Set<string>();
  // What goes wrong at Apple.
  const broken = { keys: false, token: false, revoke: false };
  const seconds = () => Math.floor(now() / 1000);

  async function statement(subject: string, nonce: string, change: Record<string, unknown> = {}, kid = 'first') {
    const claims = {
      iss: issuer,
      aud: 'com.meetmomo.momo',
      sub: subject,
      iat: seconds(),
      exp: seconds() + 600,
      nonce: hashOf(nonce),
      nonce_supported: true,
      ...change
    };
    const key = jwkOf(signers.get(kid)!.privateKey, kid, 'RS256');
    return { token: await sign(claims, key as any, 'RS256'), nonce };
  }
  const answer = (body: unknown, status = 200) => Response.json(body, { status });
  async function ours(form: URLSearchParams) {
    const key = jwkOf(own.publicKey, settings.keyId, 'ES256') as any;
    const claims = await verify(form.get('client_secret')!, key, 'ES256').catch(() => undefined);
    return (
      form.get('client_id') === 'com.meetmomo.momo' &&
      claims?.iss === settings.team &&
      claims.sub === 'com.meetmomo.momo' &&
      claims.aud === issuer
    );
  }
  const fetch = async (address: string | URL | Request, init?: RequestInit) => {
    const { origin, pathname } = new URL(String(address));
    if (origin !== issuer) throw new Error(`unexpected ${origin}`);
    asked.push(pathname);
    if (pathname === '/auth/keys') {
      if (broken.keys) return answer({}, 503);
      const current = [...signers].filter(([kid]) => !withdrawn.has(kid));
      return answer({ keys: current.map(([kid, { publicKey }]) => jwkOf(publicKey, kid, 'RS256')) });
    }
    const form = init!.body as URLSearchParams;
    if (!(await ours(form))) return answer({ error: 'invalid_client' }, 400);
    if (pathname === '/auth/token') {
      const code = form.get('code')!;
      const subject = codes.get(code);
      codes.delete(code);
      if (broken.token || !subject || form.has('nonce') || form.has('redirect_uri'))
        return answer({ error: 'invalid_grant' }, 400);
      const refresh = randomUUID();
      tokens.add(refresh);
      const { token } = await statement(subject, nonceOf());
      return answer({ access_token: randomUUID(), refresh_token: refresh, id_token: token, token_type: 'Bearer' });
    }
    if (pathname === '/auth/revoke') {
      if (broken.revoke) return answer({ error: 'invalid_request' }, 400);
      tokens.delete(form.get('token')!);
      return new Response(null, { status: 200 });
    }
    return answer({}, 404);
  };
  return {
    settings,
    fetch: fetch as typeof globalThis.fetch,
    statement,
    asked,
    tokens,
    broken,
    newKey: (kid: string) => signers.set(kid, pair()),
    withdraw: (kid: string) => withdrawn.add(kid),
    code(subject: string) {
      const code = randomUUID();
      codes.set(code, subject);
      return code;
    }
  };
}
