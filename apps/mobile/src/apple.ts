import * as Apple from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Failure } from './client.ts';

// Sign in with Apple on the system's own sheet (MOMO-US-615). Neither a name nor a mail address is asked for.
// `at`: when it was given. The server takes it for a few minutes only.
export type Vouched = { token: string; nonce: string; at: number };

// Apple signs the digest of a number only this phone knows, so that nobody else can use what it signed. `undefined`: the
// user closed the sheet. `code` ends Apple's side of it when the account is deleted.
export async function askApple(): Promise<(Vouched & { code: string }) | undefined> {
  const bytes = await Crypto.getRandomBytesAsync(32);
  const nonce = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const { identityToken, authorizationCode } = await Apple.signInAsync({ nonce: digest });
    if (!identityToken || !authorizationCode) throw new Failure('apple_unavailable', true);
    return { token: identityToken, nonce, code: authorizationCode, at: Date.now() };
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === 'ERR_REQUEST_CANCELED') return;
    // Such as a phone that is not signed in to Apple.
    if (typeof code === 'string' && code.startsWith('ERR_')) throw new Failure('apple_unavailable', true);
    throw error;
  }
}
