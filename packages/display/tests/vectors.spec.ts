import { expect, test } from 'vitest';
import { concat, hex, unhex, utf8 } from '../src/bytes.ts';
import { lock } from '../src/channel.ts';
import { channelKeys, displayId, proof, sessionSecret } from '../src/keys.ts';
import { codeScalar, scalar, spake2 } from '../src/spake2.ts';

// The firmware works out the same numbers: Tests/link-vectors.json in the momo_esp32 repository is a copy of this file.
// After a change of the protocol run vitest with -u, and copy it.
test('627.2 · 627.3 · 固件和这里算出的数字一样', async () => {
  const count = (from: number, size: number) => Uint8Array.from({ length: size }, (_, i) => (from + 7 * i) & 255);
  const address = 'aa:bb:cc:dd:ee:ff';
  const client = '7c1f1a52-8f0e-4e6e-9d7c-0a5f3b1c2d3e';
  const token = 'eyJhbGciOiJIUzI1NiJ9.eyJkZXZpY2UiOiJ0ZXN0In0.invented-for-this-test-only';
  const id = displayId(address, client);
  const phone = count(1, 16);
  const display = count(100, 16);
  const secret = unhex(sessionSecret(token, id, hex(phone), hex(display)));

  const code = '042917';
  const [x, y] = [count(3, 48), count(200, 48)];
  const names = { a: concat(utf8('momo phone'), phone), b: concat(utf8('momo display'), unhex(id), display) };
  const w = codeScalar(code, unhex(id), display);
  const a = spake2('a', w, scalar(x), names);
  const b = spake2('b', w, scalar(y), names);
  const agreed = b.finish(a.share);
  expect(a.finish(b.share)).toEqual(agreed);

  const keys = channelKeys(secret, phone, display);
  const texts = ['{"id":1,"op":"state"}', '{"id":2,"op":"join","name":"咖啡馆","secret":"password"}'];
  const [fromPhone, fromDisplay] = [lock(keys.phone), lock(keys.display)];
  const channel = texts.map(text => {
    const plain = concat(Uint8Array.of(0), utf8(text));
    return { text, phone: hex(fromPhone.seal(plain)), display: hex(fromDisplay.seal(plain)) };
  });
  const all = {
    address,
    client,
    id,
    token,
    phone: hex(phone),
    display: hex(display),
    account: { secret: hex(secret), phone: hex(proof(secret, 'phone')), display: hex(proof(secret, 'display')) },
    code: {
      code,
      x: hex(x),
      y: hex(y),
      pA: hex(a.share),
      pB: hex(b.share),
      cA: hex(agreed.a),
      cB: hex(agreed.b),
      secret: hex(agreed.secret)
    },
    channel
  };
  await expect(`${JSON.stringify(all, null, 2)}\n`).toMatchFileSnapshot('link-vectors.json');
});
