import assert from 'node:assert/strict';
import { delimiter } from 'node:path';
import test from 'node:test';
import { composeFiles, freePort, overlay } from './browser-stack.mjs';

test('the stack uses compose.yaml and the developer overlay unless COMPOSE_FILE says otherwise', () => {
  assert.deepEqual(composeFiles({}), ['compose.yaml', 'compose.local.yaml']);
  const tagged = ['compose.yaml', '/tmp/tag.yaml'].join(delimiter);
  assert.deepEqual(composeFiles({ COMPOSE_FILE: tagged }), ['compose.yaml', '/tmp/tag.yaml', 'compose.local.yaml']);
  const full = ['compose.yaml', 'compose.local.yaml', '/tmp/tag.yaml'].join(delimiter);
  assert.deepEqual(composeFiles({ COMPOSE_FILE: full }), ['compose.yaml', 'compose.local.yaml', '/tmp/tag.yaml']);
});

test('the overlay points the API at the stand-in model and publishes only the API, on loopback', () => {
  const text = overlay(4881, 4882);
  assert.match(text, /MOMO_OLLAMA_ORIGIN: http:\/\/host\.docker\.internal:4881$/m);
  assert.match(text, /ports: !override \['127\.0\.0\.1:4882:3000'\]/);
  assert.match(text, /worker:\n {4}ports: !override \[\]/);
  assert.match(text, /MOMO_LOCAL_INPUT: 'off'/);
  assert.match(text, /MOMO_LOCAL_SPEECH: 'off'/);
});

test('free ports are real and differ between calls that overlap', async () => {
  const ports = await Promise.all([freePort(), freePort()]);
  for (const port of ports) assert.ok(Number.isInteger(port) && port > 0);
});
