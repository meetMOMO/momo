import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from './workspace.mjs';

// Makes the two models of the desktop pet (MOMO-US-608) from a checkout of the momo-cat repository:
//   node scripts/pet-models.mjs [folder of momo-cat, with its dependencies installed]
// Its two smaller cats are taken as they are. They come without any motion there, because its page works every pose out
// live, so the few motions the pet needs are written into the files here. The largest cat is not used.
const cat = resolve(process.argv[2] ?? join(root, '../momo-cat'));
if (!existsSync(join(cat, 'node_modules/@gltf-transform/core'))) {
  console.error(`${cat} 里没有 momo-cat，或者还没有在那里运行 pnpm install。`);
  process.exit(1);
}
const motions = ['hold', 'hello', 'think', 'cheer', 'snooze'];

const load = path => import(pathToFileURL(join(cat, path)).href);
const { NodeIO } = createRequire(join(cat, 'package.json'))('@gltf-transform/core');
const { ACTIONS } = await load('src/cat/actions.js');
await load('src/cat/stickers.js'); // registers its actions
for (const name of Object.keys(ACTIONS)) if (!motions.includes(name)) delete ACTIONS[name];
const { bakeClips } = await load('tools/model/bake-clips.mjs');
const clips = bakeClips().filter(clip => motions.includes(clip.name));
if (clips.length !== motions.length) throw new Error('momo-cat no longer has all the motions');

const io = new NodeIO();
for (const file of ['cat-lite.glb', 'cat-mid.glb']) {
  const model = await io.readBinary(new Uint8Array(readFileSync(join(cat, 'public', file))));
  const [buffer] = model.getRoot().listBuffers();
  const nodes = new Map(
    model
      .getRoot()
      .listNodes()
      .map(node => [node.getName(), node])
  );
  const put = (type, array) => model.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  // Many tracks share their times.
  const times = new Map();
  const timesOf = array => {
    const key = array.join();
    if (!times.has(key)) times.set(key, put('SCALAR', array));
    return times.get(key);
  };
  for (const clip of clips) {
    const animation = model.createAnimation(clip.name);
    for (const track of clip.tracks) {
      const sampler = model
        .createAnimationSampler()
        .setInput(timesOf(track.times))
        .setOutput(put(track.type, track.values));
      const channel = model
        .createAnimationChannel()
        .setTargetNode(nodes.get(track.target))
        .setTargetPath(track.path)
        .setSampler(sampler);
      animation.addSampler(sampler).addChannel(channel);
    }
  }
  const made = await io.writeBinary(model);
  writeFileSync(join(root, 'apps/web/src/pet', file), made);
  console.log(`${file} ${Math.round(made.length / 1024)} KB`);
}
