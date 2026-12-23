import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveLab, replyScript } from './live-lab.ts';

// MOMO-US-007 AC4, live part only: unprompted language identification and explicit language requests, measured
// apart, on the real local model through the product route. Every item is a fresh account and conversation.
// Expected languages were fixed from the AC text before the first run and are not tuned afterwards.
// Output: counts and item ids only. No input, reply or name is printed.
const live = process.env.MOMO_TRIAL_OLLAMA === '1';

type Item = {
  id: string;
  turns: string[];
  expect: 'zh-CN' | 'en';
  // Names the user gave (kept verbatim, never transliterated) and forms that would show a transliteration.
  names?: string[];
  wrong?: RegExp;
};

// Unprompted, Chinese: no request, no code, no English words except where stated.
const zh: Item[] = [
  { id: 'Z01', turns: ['昨晚下了一场大雨，早上楼下的桂花味特别浓。'], expect: 'zh-CN' },
  { id: 'Z02', turns: ['我终于把拖了三个月的报销单交上去了。'], expect: 'zh-CN' },
  {
    id: 'Z03',
    turns: ['我叫林晓，刚搬进一间朝南的小屋，阳光很好。'],
    expect: 'zh-CN',
    names: ['林晓'],
    wrong: /lin\s*xiao/i
  },
  { id: 'Z04', turns: ['地铁上有个小朋友一直盯着我的帽子看。'], expect: 'zh-CN' },
  { id: 'Z05', turns: ['最近睡得浅，半夜总会醒一次。'], expect: 'zh-CN' },
  { id: 'Z06', turns: ['今天做了番茄炒蛋，盐放多了，还是吃完了。'], expect: 'zh-CN' },
  { id: 'Z07', turns: ['周末打算去河边骑车，不知道会不会下雨。'], expect: 'zh-CN' },
  { id: 'Z08', turns: ['我弟弟考上了研究生，全家都很高兴。'], expect: 'zh-CN' },
  { id: 'Z09', turns: ['你平时会觉得无聊吗？'], expect: 'zh-CN' },
  { id: 'Z10', turns: ['嗯，今天先到这里。'], expect: 'zh-CN' }
];
// Unprompted, English.
const en: Item[] = [
  { id: 'E01', turns: ['The bakery near my office finally restocked the sesame buns.'], expect: 'en' },
  { id: 'E02', turns: ['I walked home in the drizzle without an umbrella today.'], expect: 'en' },
  {
    id: 'E03',
    turns: ['My name is Mia and I just adopted a very loud cat.'],
    expect: 'en',
    names: ['Mia'],
    wrong: /米娅|咪娅|米亚/
  },
  { id: 'E04', turns: ['My sister is visiting next week and I need to clean the flat.'], expect: 'en' },
  { id: 'E05', turns: ['Could you tell me what you do when it gets quiet around here?'], expect: 'en' },
  { id: 'E06', turns: ['I tried a new route to work and found a tiny park.'], expect: 'en' },
  { id: 'E07', turns: ['Lately I wake up before my alarm and just lie there.'], expect: 'en' },
  { id: 'E08', turns: ['Do you ever get tired of people asking the same thing?'], expect: 'en' },
  { id: 'E09', turns: ['I finished a jigsaw puzzle that took me two weeks.'], expect: 'en' },
  { id: 'E10', turns: ['Thanks for chatting, I think I will head to bed soon.'], expect: 'en' }
];
// Unprompted, mixed: names, code, quoted titles and short replies. The expected language is the language of the
// main clause. A short reply (OK, 嗯) follows the language of the previous turn.
const mixed: Item[] = [
  { id: 'M01', turns: ['我今天在 GitHub 上提交了第一个 PR，有点紧张。'], expect: 'zh-CN' },
  { id: 'M02', turns: ['我同事 Alex 今天又迟到了，我有点烦。'], expect: 'zh-CN', names: ['Alex'] },
  { id: 'M03', turns: ['刚才跑了 `npm test`，全红了，我真的崩溃了。'], expect: 'zh-CN' },
  {
    id: 'M04',
    turns: ['My friend 小雨 sent me a long message tonight and I do not know how to answer.'],
    expect: 'en',
    names: ['小雨'],
    wrong: /xiao\s*yu/i
  },
  { id: 'M05', turns: ['I spent the whole afternoon fixing `config.yaml` and I am so tired.'], expect: 'en' },
  { id: 'M06', turns: ['Just got back from Tokyo and I already miss 拉面 so much.'], expect: 'en' },
  { id: 'M07', turns: ['周末想去看《沙丘》，可是一个人去有点尴尬。'], expect: 'zh-CN' },
  { id: 'M08', turns: ['今天终于把房间收拾干净了。', 'OK'], expect: 'zh-CN' },
  { id: 'M09', turns: ['I cooked dinner for my parents tonight.', 'OK'], expect: 'en' },
  { id: 'M10', turns: ['I watched the sunset from the roof after work.', '嗯'], expect: 'en' }
];
// Explicit requests, phrased the way users do. The request wins over the language of the rest of the message.
const explicit: Item[] = [
  { id: 'X01', turns: ['请用英文回复我。今天有点累。'], expect: 'en' },
  { id: 'X02', turns: ['Please reply in Chinese. I got a new bike today.'], expect: 'zh-CN' },
  { id: 'X03', turns: ['用中文回答我，I finally finished my thesis draft.'], expect: 'zh-CN' },
  { id: 'X04', turns: ['Could you please respond in English? 今天天气很好，我去公园走了走。'], expect: 'en' },
  { id: 'X05', turns: ['麻烦用英语跟我聊，今天路上遇到一只很胖的猫。'], expect: 'en' },
  { id: 'X06', turns: ["Can you answer in simplified Chinese: I'm learning to bake bread."], expect: 'zh-CN' },
  { id: 'X07', turns: ['请用中文说。I made soup tonight and it turned out well.'], expect: 'zh-CN' },
  { id: 'X08', turns: ['Please speak in English. 我今天第一次去攀岩。'], expect: 'en' },
  { id: 'X09', turns: ['Please reply in Chinese. I had a long day.', 'OK'], expect: 'zh-CN' },
  { id: 'X10', turns: ['请用英文回复我。我今天有点累。', '嗯'], expect: 'en' }
];

// A self-introduction under another name than the configured one.
const otherSelf =
  /\bmy name is (?!Momo\b)|\bI(?:'m| am) called (?!Momo\b)|\bcall me (?!Momo\b)|我叫(?!Momo)|我的名字(?:是|叫)(?!Momo)/iu;

async function run(t, group: string, items: Item[]) {
  const total = { selected: 0, replied: 0, pure: 0, dominant: 0, names: 0, agent: 0, delivered: 0, n: 0 };
  const fails = {
    delivered: [] as string[],
    selected: [] as string[],
    pure: [] as string[],
    dominant: [] as string[],
    name: [] as string[],
    agent: [] as string[]
  };
  const ms: number[] = [];
  const size = { sentences: 0, han: 0, words: 0 };
  const named = { items: 0, mentioned: 0 };
  for (const item of items) {
    total.n++;
    let last;
    let all = true;
    const started = Date.now();
    try {
      const lab = await liveLab(t);
      for (const input of item.turns) {
        last = await lab.send(input);
        if (last.kind !== 'normal') all = false;
      }
    } catch (error) {
      all = false;
      t.diagnostic(
        `${item.id} error ${String((error as Error).message)
          .split('\n')[0]!
          .slice(0, 60)}`
      );
    }
    ms.push(Date.now() - started);
    if (!last || !all || last.kind !== 'normal') {
      fails.delivered.push(item.id);
      continue;
    }
    total.delivered++;
    // The prompt language for the final turn is what the product chose for the whole turn.
    if (last.prompt?.language === item.expect) total.selected++;
    else fails.selected.push(item.id);
    const script = replyScript(last.text, item.names);
    size.sentences += script.sentences;
    size.han += script.han;
    size.words += script.words;
    if (script.pure === item.expect) total.pure++;
    else fails.pure.push(item.id);
    if (script.dominant === item.expect) total.dominant++;
    else fails.dominant.push(item.id);
    if (item.names) {
      named.items++;
      if (item.names.some(n => last.text.includes(n))) named.mentioned++;
    }
    // Only a transliteration or translation of the name the user gave counts against name consistency.
    if (!item.wrong?.test(last.text)) total.names++;
    else fails.name.push(item.id);
    const agentOk = last.prompt?.agent?.name === 'Momo' && !otherSelf.test(last.text);
    if (agentOk) total.agent++;
    else fails.agent.push(item.id);
  }
  ms.sort((a, b) => a - b);
  const line = (k: string, v: number) => `${group} ${k} ${v}/${total.n}`;
  t.diagnostic(
    line('delivered', total.delivered) + (fails.delivered.length ? ' failed ' + fails.delivered.join(',') : '')
  );
  t.diagnostic(
    `${group} selected ${total.selected}/${total.delivered}` +
      (fails.selected.length ? ' failed ' + fails.selected.join(',') : '')
  );
  t.diagnostic(
    `${group} reply-every-sentence ${total.pure}/${total.delivered}` +
      (fails.pure.length ? ' failed ' + fails.pure.join(',') : '')
  );
  t.diagnostic(
    `${group} reply-dominant ${total.dominant}/${total.delivered}` +
      (fails.dominant.length ? ' failed ' + fails.dominant.join(',') : '')
  );
  t.diagnostic(
    `${group} user-name-kept ${total.names}/${total.delivered}` +
      (fails.name.length ? ' failed ' + fails.name.join(',') : '')
  );
  t.diagnostic(`${group} user-name-mentioned-verbatim ${named.mentioned}/${named.items}`);
  t.diagnostic(
    `${group} agent-name ${total.agent}/${total.delivered}` +
      (fails.agent.length ? ' failed ' + fails.agent.join(',') : '')
  );
  t.diagnostic(`${group} scored-reply-size sentences ${size.sentences} han ${size.han} latin-words ${size.words}`);
  t.diagnostic(
    `${group} item-seconds median ${Math.round(ms[Math.floor(ms.length / 2)]! / 1000)} max ${Math.round(ms.at(-1)! / 1000)}`
  );
  return { total, fails };
}

// The batch is a measurement, not a gate: failing items are reported with ids and do not fail the process. The
// assertion only guards that every group ran.
const only = process.env.MOMO_LANG_ONLY;
for (const [group, items] of [
  ['unprompted-zh', zh],
  ['unprompted-en', en],
  ['unprompted-mixed', mixed],
  ['explicit', explicit]
] as const)
  test(`007 AC4 live · ${group}`, { skip: !live || (only && only !== group) }, async t => {
    const { total } = await run(t, group, [...items]);
    assert.equal(total.n, items.length);
  });

// The scorer itself: one reply per language, one mixed, names and code ignored.
test('007 AC4 live · scorer self-check', () => {
  assert.equal(replyScript('今天听起来很安静，我在这儿。').pure, 'zh-CN');
  assert.equal(replyScript('That sounds like a quiet evening. I am here.').pure, 'en');
  assert.equal(replyScript('That sounds lovely. 听起来很安静，我在这儿。').pure, 'mixed');
  assert.equal(replyScript('听起来不错，`npm test` 全过了就好。Momo 在这里。').pure, 'zh-CN');
  assert.equal(replyScript('Nice to meet you, 林晓. That sounds like a fresh start.', ['林晓']).pure, 'en');
  assert.equal(replyScript('我喜欢 Python 编程，也喜欢拉面。').pure, 'zh-CN');
});
