import { mock } from 'node:test';
import { calendar } from './comparison-clock.mjs';

// Only the isolated, local SDK server owns the synthetic business clock.
// Do not mock the evaluator's latency measurements, timeouts or timers.
if (process.argv.includes('server') && process.argv.includes('--listen')) {
  mock.timers.enable({ apis: ['Date'], now: Date.parse(calendar.instant) });
}
