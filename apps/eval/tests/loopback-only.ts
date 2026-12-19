import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { Socket } from 'node:net';

// Preload only in the evaluator and its Node descendants. A broken provider override
// must fail before DNS lookup, not send the synthetic prompt to a public endpoint.
const { connect } = Socket.prototype;
Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === 'object' ? options.host : args[1];
  if (typeof host === 'string' && host !== '127.0.0.1' && host !== '::1') throw new Error('Non-loopback connection');
  return connect.apply(this, args);
};

// The runner clears both execArgv and env on fork. Pass only this guard through
// to the isolated trial and the real Letta app-server it spawns.
const { fork } = childProcess;
childProcess.fork = ((file, args, options) =>
  fork(file, args, {
    ...options,
    env: { ...options.env, NODE_OPTIONS: `--import=${import.meta.url}` }
  })) as typeof fork;
syncBuiltinESMExports();
