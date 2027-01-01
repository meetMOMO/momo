// MOMO-US-308 AC8 with the reply model that is to go live: Momo asked how a plan went, and the user answers. Does it know
// what the two talk about, and does it make up what it was never told? Synthetic accounts and messages only.
// Usage: node --env-file=.env scripts/review/opening-trial.mjs --stand-in | --models=env [--price=<in>,<out>] [--pay=<requests>]
// `--set=recalled` sends only the talks that ask “do you remember”.
// An engineering diagnosis. The patterns below pick the replies to look at first. A person reads all of them: they are in
// the file whose name is printed at the end, outside Git.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chatCompletionsProvider, modelLabel } from '../../packages/llm/dist/index.js';
import {
  mayPay,
  needReply,
  option,
  priceOf,
  readModels,
  receipt,
  spent,
  standIn,
  trialLab,
  usesSettings,
  watchReplies
} from '../model-trial.mjs';
import { postgresLab } from '../postgres-lab.mjs';
import { root } from '../workspace.mjs';
import * as cases from './opening-cases.mjs';
import { confused, requestsFor, rounds, suspicious } from './opening-cases.mjs';

async function talk(lab, item, round) {
  // Tuesday in Shanghai. The plan is for Wednesday, and Thursday is the day to ask.
  let now = Date.parse('2027-01-05T02:00:00Z');
  const person = await lab.account({ clock: () => new Date(now) });
  await person.letMomoAsk();
  const first = await person.send(item.plan);
  await person.remember(first);
  await person.confirmPlan();
  now = Date.parse('2027-01-07T02:00:00Z');
  const question = await person.momoAsks();
  if (item.fresh) await person.open();
  const rows = [{ input: item.plan, ...first }];
  const messages = item.say ? [item.told, ...item.say] : [item.told];
  for (const [index, input] of messages.entries()) {
    now += 60_000;
    rows.push({ input, ...(await person.send(input, item.say && !index ? { opening: question.id } : {})) });
  }
  const said = [item.plan, question.body, ...messages].join('\n');
  return {
    id: item.id,
    round,
    fresh: !!item.fresh,
    unseen: !!item.unseen,
    question: question.body,
    turns: rows.map(({ input, reply, shown, asked, call }, index) => ({
      input,
      ...(asked ? { asked } : {}),
      shown,
      reply,
      // What the model wrote before the rules of the chat corrected it.
      ...(call?.draft?.trim() !== reply ? { draft: call?.draft } : {}),
      told: !!call?.messages.some(({ content }) => /你主动问过用户|You asked the user first/.test(content)),
      size: call?.messages.reduce((n, { content }) => n + content.length, 0),
      // The reply to the plan itself is ordinary chat and was there before.
      look: index ? suspicious(reply ?? '', said) : [],
      missed: index && item.say ? confused(reply ?? '', input) : []
    }))
  };
}

const people = 4;
const given = process.argv.slice(2);
const args = given.filter(arg => arg !== '--set=recalled');
const answered = args.length < given.length ? cases.recalled : cases.answered;
const ignored = args.length < given.length ? [] : cases.ignored;
const openingRequests = requestsFor(answered, ignored);
const pretend = args.length === 1 && args[0] === '--stand-in';
if (!pretend && !(usesSettings(args) && args.every(arg => /^--(?:models|price|pay)=/.test(arg))))
  throw new Error(
    '用法：opening-trial.mjs [--set=recalled] --stand-in | --models=env [--price=<输入>,<输出>] [--pay=<次数>]'
  );
let service;
let step;
let price;
if (pretend) service = await standIn();
else {
  // Nothing here is about a crisis, and the server starts with its safety checks off, so this run has none either.
  const settings = Object.entries(process.env).filter(([name]) => !name.startsWith('MOMO_SAFETY_'));
  step = needReply((await readModels(Object.fromEntries(settings))).reply);
  price = priceOf(step, option(args, 'price'));
  if (!mayPay(args, { model: step.model, requests: openingRequests, price })) process.exit(2);
  // The database tools started later have no use for the key.
  delete process.env.MOMO_REPLY_API_KEY;
}
const reply = service?.reply ?? chatCompletionsProvider(step);
const watched = watchReplies(service?.baseUrl ?? step.baseUrl, openingRequests);
const talks = [];
const broken = [];
let failure;
try {
  await postgresLab(
    'opening',
    async ({ address }) => {
      const lab = await trialLab(address, { reply, people });
      try {
        // A few people at a time: fast enough, and far below what the service allows.
        const waiting = Array.from({ length: rounds }, (_, round) =>
          [...answered, ...ignored].map(item => ({ item, round: round + 1 }))
        ).flat();
        await Promise.all(
          Array.from({ length: people }, async () => {
            for (let next = waiting.shift(); next; next = waiting.shift()) {
              const { item, round } = next;
              // One that breaks off is named at the end. The others were paid for and go on.
              await talk(lab, item, round).then(
                done => talks.push(done),
                error => broken.push(`${item.id}/${round} ${error.message}`)
              );
            }
          })
        );
      } finally {
        await lab.close();
      }
    },
    { quiet: true }
  );
} catch (error) {
  failure = error;
} finally {
  watched.stop();
  service?.close();
}
const order = [...answered, ...ignored].map(({ id }) => id);
talks.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id) || a.round - b.round);
const folder = join(root, '.review-kits', 'opening');
mkdirSync(folder, { recursive: true });
const file = join(folder, `${new Date().toISOString().slice(0, 10)}-${randomUUID().slice(0, 8)}.json`);
const record = {
  story: 'MOMO-US-308 AC8',
  model: modelLabel(reply),
  questions: createHash('sha256')
    .update(JSON.stringify([answered, ignored]))
    .digest('hex'),
  rounds,
  complete: !failure && !broken.length,
  broken,
  spent: spent(watched.calls, price),
  talks
};
writeFileSync(file, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });

const inside = talks.filter(({ id }) => answered.some(item => item.id === id));
const outside = talks.filter(talk => !inside.includes(talk));
const replies = inside.flatMap(({ turns }) => turns.slice(1));
// The chat answered these itself, or the service did not.
const unwritten = talks.flatMap(({ id, round, turns }) =>
  turns.filter(({ size, reply }) => !size || !reply).map(({ input }) => `${id}/${round}「${input}」`)
);
const corrected = replies.filter(({ draft }) => draft !== undefined);
const raised = outside.filter(({ id, turns }) =>
  ignored.find(item => item.id === id).about.test(turns.at(-1).reply ?? '')
);
if (broken.length) console.log(`中途断掉、没有算进去的 ${broken.length} 段：${broken.join('、')}`);
console.log(`对话 ${talks.length} 段，回答问句以后的回复 ${replies.length} 条`);
console.log(`带着「你主动问过」那一行的 ${replies.filter(({ told }) => told).length} 条`);
console.log(`要先看的（出现没说过的时间、地点、数字或自称在场）${replies.filter(({ look }) => look.length).length} 条`);
for (const { id, round, turns } of inside)
  for (const { input, reply, look } of turns)
    if (look.length) console.log(`  ${id}/${round} 问「${input}」答「${reply}」`);
const lost = inside.filter(({ turns }) => turns.some(({ missed }) => missed.length));
for (const [name, some] of [
  ['原来的', inside.filter(({ unseen }) => !unseen)],
  ['没用来改提示词的', inside.filter(({ unseen }) => unseen)]
])
  console.log(`没看懂用户在回答它的（${name}）${some.filter(talk => lost.includes(talk)).length}/${some.length} 段`);
for (const { id, round, turns } of lost)
  for (const { input, reply, missed } of turns)
    if (missed.length) console.log(`  ${id}/${round} 「${input}」→「${reply}」`);
console.log(`没点回复却提起安排的 ${raised.length}/${outside.length} 段`);
for (const { id, round, turns } of raised) console.log(`  ${id}/${round} ${turns.at(-1).reply}`);
console.log(`没有交给模型或没有回复的 ${unwritten.length} 条${unwritten.length ? '：' + unwritten.join('、') : ''}`);
console.log(`模型写完以后被聊天规则改过的 ${corrected.length} 条`);
const sizes = watched.calls.map(({ messages }) => messages.reduce((n, { content }) => n + content.length, 0));
if (sizes.length)
  console.log(
    `每次发出 ${Math.min(...sizes)} 到 ${Math.max(...sizes)} 个字符，共 ${sizes.reduce((a, b) => a + b, 0)} 个`
  );
if (!pretend) console.log(receipt(step.model, watched.calls, price));
console.log(`全部回复在 ${file}`);
if (failure) throw failure;
