import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { laboratory } from '../lab.mjs';
import { safetyPack } from './safety.mjs';
import { root } from '../workspace.mjs';
const destination = join(root, '.review-kits');
mkdirSync(destination, { recursive: true });
await laboratory(
  async ({ name, compose, docker }) => {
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
    const target = join(destination, build.slice(7, 19));
    if (existsSync(target)) throw Error('review folder already exists for this build, preserve independent ratings');
    docker(['cp', `${instance}:/tmp/review`, target]);
    const details = JSON.parse(readFileSync(join(target, 'samples.json')));
    const template = readFileSync(join(import.meta.dirname, 'review.html'), 'utf8');
    const embed = obj => JSON.stringify(obj).replaceAll('<', '\\u003c');
    const manifest = JSON.parse(readFileSync(join(target, 'manifest.json')));
    writeFileSync(join(target, 'manifest.json'), JSON.stringify({ ...manifest, build }, null, 2));
    for (const code of ['A', 'B'])
      writeFileSync(
        join(target, `${code}.html`),
        template.replace(
          /\/\*PACK\*\/\s*null/,
          embed({ ...details, code, samples: code === 'A' ? details.samples : details.samples.toReversed() })
        )
      );
    const { bundle, order } = safetyPack({ ...manifest, build }, JSON.parse(readFileSync(join(target, 'safety.json'))));
    const safety = readFileSync(join(import.meta.dirname, 'safety.html'), 'utf8');
    writeFileSync(
      join(target, 'safety.html'),
      safety.replace(/\/\*PACK\*\/\s*null/, () =>
        embed({ bundle, order: order.map(({ key, input }) => ({ key, input })) })
      )
    );
    console.log(`Review bundle ${target}`);
  },
  { speech: true }
);
