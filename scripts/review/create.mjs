import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runBrowser } from '../../apps/web/bench/run.mjs';
import { laboratory } from '../lab.mjs';
import { safetyPack } from './safety.mjs';
import { offlineAudio, pairSamples, seal, verifyKit } from './paired.mjs';
import { template, writeReviewPages } from './pages.mjs';
import { root } from '../workspace.mjs';

const destination = join(root, '.review-kits');
const [channel = 'speech', extra] = process.argv.slice(2);
if (!['text', 'speech'].includes(channel) || extra !== undefined)
  throw Error('node scripts/review/create.mjs [text|speech]');
const speech = channel === 'speech';
mkdirSync(destination, { recursive: true });

await laboratory(
  async ({ name, compose, docker, start, psql }) => {
    const instance = `${name}-pack`;
    compose(
      'run',
      '--name',
      instance,
      '-T',
      '--no-deps',
      '-e',
      'TEST_WORKER_URL=postgres://ember_worker:local-worker@postgres/ember',
      'api',
      'node',
      'apps/api/tests/review-export.mjs'
    );
    const build = docker(['inspect', '--format', '{{.Image}}', instance]);
    assert.equal(docker(['inspect', '--format', '{{.Image}}', compose('ps', '-q', 'mock')]), build);
    const target = join(destination, `${build.slice(7, 19)}-${speech ? 'paired' : 'text'}`);
    if (existsSync(target)) throw Error('review folder already exists for this build, preserve independent ratings');
    const staging = mkdtempSync(join(destination, '.staging-'));
    try {
      docker(['cp', `${instance}:/tmp/review/.`, staging]);
      const file = name => join(staging, name);
      const { samples: scenarios, version } = JSON.parse(readFileSync(file('scenarios.json')));
      const api = await start('api', [
        '-e',
        'EMBER_EVALUATION=review',
        '-e',
        'EMBER_GREETING=off',
        '-e',
        `EMBER_SPEECH=${speech ? 'synthetic' : 'off'}`
      ]);
      assert.equal(docker(['inspect', '--format', '{{.Image}}', api.id]), build);
      const rows = await runBrowser(api, channel, scenarios);
      assert.equal(psql("select count(*) from call_attempts where purpose='speech'"), speech ? '30' : '0');
      assert.equal(psql('select count(*) from audio_requests'), speech ? '30' : '0');
      assert.equal(psql('select count(*) from greetings'), '0');
      const query = speech
        ? `select json_agg(r) from (
      select t.user_id, t.id as turn_id, t.reply_id, t.input, t.reply, extract(epoch from t.committed_at)*1000 as committed,
             a.id as ticket, a.voice, a.config, c.id as attempt
      from audio_requests a join turns t on t.id=a.turn_id and t.user_id=a.user_id
      join call_attempts c on c.user_id=t.user_id and c.purpose='speech' and c.version=a.config
        and c.operation=concat_ws('/',t.id,a.voice,a.config,a.consent_version)
      where t.state='committed' and t.removed_at is null and t.kind='normal'
        and a.state='finished' and c.outcome='success'
    ) r`
        : `select json_agg(r) from (
      select distinct on (user_id) user_id, id as turn_id, reply_id, input, reply, extract(epoch from committed_at)*1000 as committed
      from turns where user_id ~ '^lab-[0-9]+$' and state='committed' and removed_at is null and kind='normal'
      order by user_id, committed_at desc
    ) r`;
      const samples = pairSamples(scenarios, rows, JSON.parse(psql(query)), channel);
      const audio = speech ? new Map(rows.map(row => [row.id, offlineAudio(row.wav)])) : undefined;
      const manifest = speech
        ? seal({ build, version }, samples, id => audio.get(id))
        : seal({ build, version, channel }, samples);
      if (audio) for (const [id, wav] of audio) writeFileSync(file(`${id}.wav`), wav);
      writeFileSync(file('manifest.json'), JSON.stringify(manifest, null, 2));
      writeFileSync(file('samples.json'), JSON.stringify({ bundle: manifest.bundle, samples }, null, 2));
      rmSync(file('scenarios.json'));
      verifyKit(staging);
      writeReviewPages(staging, manifest, samples);
      const { bundle, order } = safetyPack(manifest, JSON.parse(readFileSync(file('safety.json'))));
      writeFileSync(
        file('safety.html'),
        template('safety.html', { bundle, order: order.map(({ key, input }) => ({ key, input })) })
      );
      renameSync(staging, target);
      console.log(JSON.stringify({ target, build, bundle: manifest.bundle, ...manifest.metrics }));
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  },
  { speech }
);
