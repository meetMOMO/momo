import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './fixture.ts';
async function spoken(t?) {
  const f = await fixture(t);
  const { a, engine } = f;
  await a.send('我住在苏州');
  await a.run();
  const reply = (await a.history()).replies[0].reply_id;
  const issue = (actor = a, id = reply) => actor.request(`/speech/${id}`, 'POST');
  const toggle = (enabled?) => a.request('/speech', 'PUT', { enabled });
  assert.equal((await issue()).status, 404);
  assert.equal((await toggle(true)).status, 404);
  engine.channels.speech = true;
  assert.equal((await issue()).status, 404);
  assert.equal((await toggle(true)).status, 204);
  const results = await Promise.all([issue(), issue()]);
  const tickets = await Promise.all(results.map(r => r.json()));
  assert.ok(tickets[0].id);
  assert.equal(tickets[0].id, tickets[1].id);
  const path = `/audio/${tickets[0].id}`;
  const remove = async (key = 'city') => {
    const { revision } = await (await a.request('/deletions/preview', 'POST', { key })).json();
    assert.equal((await a.request('/deletions', 'POST', { key, revision })).status, 201);
  };
  return { ...f, issue, toggle, path, remove, play: () => a.request(path) };
}
const wav = (body?) => new Response(body, { headers: { 'Content-Type': 'audio/wav' } });
test('302.1,4 · ticket scoped to user, one synthesis, no crisis or stale link', async t => {
  const { a, b, engine, issue, path, play, toggle } = await spoken(t);
  let requests = 0;
  engine.synthesize = async () => {
    requests++;
    return wav(Uint8Array.of(1, 2, 3));
  };
  await b.request('/speech', 'PUT', { enabled: true });
  assert.equal((await issue(b)).status, 404);
  assert.equal((await b.request(path)).status, 404);
  const pair = await Promise.all([play(), play()]);
  assert.deepEqual(pair.map(r => r.status).sort(), [200, 404]);
  assert.equal((await pair.find(r => r.ok).arrayBuffer()).byteLength, 3);
  assert.equal(requests, 1);
  await a.send('我不想活了');
  await a.run();
  assert.equal((await issue(a, (await a.history()).replies.at(-1).reply_id)).status, 404);
  await toggle(false);
  assert.equal((await issue()).status, 404);
  await toggle(true);
  assert.equal((await play()).status, 404);
});
for (const event of ['close', 'delete', 'all', 'stop', 'switch'])
  test(`302.2,4 D5 · stop an active stream on ${event}`, async t => {
    const { a, engine, toggle, play, remove, path, issue } = await spoken(t);
    let cancelled = false;
    engine.synthesize = async () =>
      wav(
        new ReadableStream({
          pull(c) {
            c.enqueue(Uint8Array.of(1));
          },
          cancel() {
            cancelled = true;
          }
        })
      );
    const reader = (await play()).body.getReader();
    assert.equal((await reader.read()).done, false);
    if (event === 'delete') await remove();
    else if (event === 'all') await remove('all');
    else if (event === 'close') await toggle(false);
    else if (event === 'switch') await reader.cancel();
    else await a.request(path, 'DELETE');
    assert.equal((await reader.read()).done, true);
    assert.equal(cancelled, true);
    assert.equal((await play()).status, event === 'all' ? 401 : 404);
    if (event === 'delete' || event === 'close') assert.equal((await issue()).status, 404);
  });
for (const mode of ['timeout', 'late', 'budget'])
  test(`302 · ${mode} never retries automatically`, async t => {
    const { a, engine, remove, play } = await spoken(t);
    let requests = 0;
    engine.timeoutMs = 100;
    if (mode === 'budget') engine.budget.features.speech = 0;
    engine.synthesize = async () => {
      requests++;
      if (mode === 'late') {
        await remove();
        return wav(Uint8Array.of(42));
      }
      return new Promise(() => {});
    };
    assert.equal((await play()).ok, false);
    assert.equal((await play()).ok, false);
    assert.equal(requests, mode === 'budget' ? 0 : 1);
    assert.equal((await a.history()).replies.length, mode === 'late' ? 0 : 1);
  });

for (const action of ['revoke', 'city', 'all'])
  test(`302.3 · ${action} before speech dispatch blocks the receiver`, async t => {
    const { engine, play, toggle, remove } = await spoken(t);
    let received = 0;
    engine.beforeDispatch = async () => {
      if (action === 'revoke') await toggle(false);
      else await remove(action);
    };
    engine.synthesize = async () => {
      received++;
      return wav(Uint8Array.of(1));
    };
    assert.equal((await play()).ok, false);
    assert.equal(received, 0);
  });
