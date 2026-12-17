import { connect } from '@meetMOMO/momo-database';
import { claim } from '../dist/chat/store.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { syntheticProvider } from '../dist/chat/policy.js';
const [user, phase] = process.argv.slice(2);
const db = connect();
const turn = await claim(db, user, phase === 'before' ? 300 : 15000);
if (!turn) throw new Error('missing claim');
if (phase === 'after')
  await executeTurn(
    createEngine(db, syntheticProvider(new URL(process.env.MOCK_ORIGIN)), id => id === user),
    turn
  );
process.send(phase);
