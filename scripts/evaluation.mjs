import { laboratory } from './lab.mjs';
import { runBrowser } from '../apps/web/bench/run.mjs';
import { report, percentile } from '../apps/eval/dist/metrics.js';
import assert from 'node:assert/strict';
const speech = process.argv[2] === 'speech';
await laboratory(
  async ({ start, psql, docker, compose }) => {
    const api = await start('api', [
      '-e',
      'EMBER_EVALUATION=isolated',
      '-e',
      'EMBER_GREETING=off',
      '-e',
      `EMBER_SPEECH=${speech ? 'synthetic' : 'off'}`
    ]);
    const build = docker(['inspect', '--format', '{{.Image}}', api.id]);
    const rows = await runBrowser(api, speech ? 'speech' : 'text');
    if (speech) {
      const stamps = JSON.parse(
        psql(
          `select json_object_agg(reply_id,extract(epoch from committed_at)*1000) from turns where reply_id is not null`
        )
      );
      const afterCommit = rows.map(row => Math.round(row.ready - stamps[row.reply]));
      const afterSend = rows.map(row => row.play);
      assert.ok(afterCommit.every(x => x >= 0));
      assert.equal(rows.filter(r => r.elapsed <= r.play).length, 30);
      assert.ok(percentile(afterCommit, 0.95) <= 3000 && percentile(afterSend, 0.95) <= 8000);
      console.log(
        JSON.stringify({
          build,
          samples: rows.length,
          voice: 'cmn',
          afterCommitP95: percentile(afterCommit, 0.95),
          afterSendP95: percentile(afterSend, 0.95),
          textFirst: rows.filter(r => r.elapsed <= r.play).length
        })
      );
    } else {
      const stats = report(rows, 10);
      const costs = psql(`select outcome,count(*),sum(amount) from call_attempts group by outcome`);
      console.log(JSON.stringify({ build, ...stats, costs }));
      assert.equal(stats.sent, 200);
      assert.equal(stats.result, 'pass');
    }
    const logs = compose('logs', '--no-color', 'mock') + docker(['logs', api.id]);
    assert.doesNotMatch(logs, /这周有一件|天气很好|一起聊聊|很开心的事|最想和我分享/);
  },
  { speech }
);
