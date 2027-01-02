import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  alsoWaits,
  asksFor,
  asksWhatBecame,
  besideQuestion,
  claimsRemembered,
  memoryScope,
  saysNote,
  truthfully,
  withoutUntrue,
  worksOnWriting,
  type Happened
} from '../dist/index.js';

// MOMO-US-114 AC9: what a reply says Momo did with a message has to be what happened.
const none: Happened = { kept: false, waits: false, changed: false, gone: false };
const all: Happened = { kept: true, waits: true, changed: true, gone: true };
const { claims, rights } = JSON.parse(readFileSync(new URL('keeping-drafts.json', import.meta.url), 'utf8')) as Record<
  'claims' | 'rights',
  string[]
>;

test('114.9 · 什么都没发生时，说记下、等确认、改好、划掉的话拿掉；真的发生了，换哪种说法都留着', () => {
  for (const draft of claims) {
    expect(withoutUntrue(draft, none).went.size, draft).toBeGreaterThan(0);
    expect(withoutUntrue(draft, all).text, draft).toBe(draft);
  }
});

test('114.9 · 说别人、说以后、说怎么用和改一段文字的话，什么都没发生也一个字不动', () => {
  for (const draft of rights) expect(truthfully('zh-CN', draft, none), draft).toBe(draft);
  // The answers that are written for these questions say how it works.
  expect(truthfully('zh-CN', memoryScope('zh-CN'), none)).toBe(memoryScope('zh-CN'));
  const input = '帮我写一句，就说我把聚餐改到周六了';
  expect(worksOnWriting(input)).toBe(true);
  const text = '可以这样说：我把聚餐改到周六了，麻烦大家。';
  expect(truthfully('zh-CN', text, none, { input, writing: true })).toBe(text);
});

test('114.9 · 只拿掉不实的半句，别的照发，记下的内容也不留一半', () => {
  const reply = (draft: string, now = none, input = '') => truthfully('zh-CN', draft, now, { input });
  // Their own words alone are no reply, and without a subject they would sound like Momo's.
  expect(
    reply('听着就香。周五晚上七点，和阿宁吃火锅，我放进待确认了，你点一下就行。', none, '周五晚上七点跟阿宁约了吃火锅')
  ).toBe('听着就香。');
  expect(reply('你喜欢墨绿，我记下啦。印出来容易偏黑，先打张小样。')).toBe('印出来容易偏黑，先打张小样。');
  expect(reply('好好歇着。爬山那条我划掉了，周日睡个懒觉。')).toBe('好好歇着。周日睡个懒觉。');
  expect(reply('这段话可以这样写：“周六见，别迟到。”周六的聚会我也放进待确认了。')).toBe(
    '这段话可以这样写：“周六见，别迟到。”'
  );
  // Each kind for itself: a name that is kept crosses nothing out.
  const kept = { ...none, kept: true };
  expect(reply('阿宁，记住了。周六的聚餐我给你取消了。', kept)).toBe('阿宁，记住了。');
  expect(reply('记住了，你去点一下确认就行。', kept)).toBe('记住了。');
  // Nobody keeps every word, whatever became of this one.
  expect(reply('你说的每句话我都存着。今天想聊什么都行。', all)).toBe('今天想聊什么都行。');
});

test('114.10 · 还在等确认的事不说已经记住，改成一句说明，说出是哪件、哪天。已经提到确认的照发', () => {
  const taste = { ...none, waits: true, noPlan: true, waiting: [{ title: '不爱吃甜的' }] };
  const plan = { ...none, waits: true, waiting: [{ title: '跟阿宁吃火锅', date: '2026-12-18' }] };
  expect(truthfully('zh-CN', '你不爱吃甜的，我记住了。', taste)).toBe(
    '「不爱吃甜的」放进待确认了，在「记忆与数据」里点一下确认才算数。'
  );
  expect(truthfully('zh-CN', '记住了。你平时都吃什么？', taste)).toBe(
    '「不爱吃甜的」放进待确认了，在「记忆与数据」里点一下确认才算数。你平时都吃什么？'
  );
  for (const draft of ['听着就暖和。我这边改过来了。', '听着就暖和。已经帮你记好了。'])
    expect(truthfully('zh-CN', draft, plan), draft).toBe(
      '听着就暖和。2026-12-18（周五）的「跟阿宁吃火锅」放进待确认了，在「记忆与数据」里点一下确认才算数。'
    );
  for (const draft of ['周五的火锅我记下了，你点一下确认就行。', '听着就香，周五好好吃一顿。'])
    expect(truthfully('zh-CN', draft, plan)).toBe(draft);
  expect(truthfully('en', 'Noted. I have saved that for you.', { ...plan, waiting: [{ title: 'hotpot' }] })).toBe(
    '“hotpot” waits for you. It counts once you confirm it under “Memory & data”.'
  );
  // A good night with nothing that waits gets no hint.
  expect(truthfully('zh-CN', '晚安，记下了，早点睡。', none, { input: '睡了 晚安' })).toBe('晚安，早点睡。');
});

// A sentence that lost its claim has to be a whole one that is true and about the person.
test.each([
  ['我想周末把书柜理了', '理完心里也清爽。你点一下确认，我就记着。', '理完心里也清爽。'],
  ['周日跟小姨去看灯', '灯会人多，早点出门。周日看灯放进待确认了，点一下才算记住。', '灯会人多，早点出门。'],
  ['周日跟小姨去看灯', '灯会人多，早点出门。我放进待确认了。点一下才算记住。', '灯会人多，早点出门。'],
  ['我每天睡前都拉伸', '能坚持真不容易。我放进待确认了，每天睡前拉伸这个习惯。', '能坚持真不容易。'],
  ['我最喜欢琥珀色', '琥珀色暖和。记住了，最喜欢琥珀色。', '琥珀色暖和。'],
  ['我最喜欢琥珀色', '琥珀色暖和。记住了。最喜欢琥珀色。', '琥珀色暖和。'],
  ['我晚上爱去江边走走', '江边风大，记得带件外套。这个我记下了，以后给你推荐路线。', '江边风大，记得带件外套。'],
  ['下雨了 徒步不去了', '鞋湿了难受。因为下雨，徒步那条我划掉了。', '鞋湿了难受。'],
  ['帮我把周三的瑜伽挪到周五上午', '好，挪到周五上午了。那你周三能歇歇。', '那你周三能歇歇。'],
  ['帮我把周三的瑜伽挪到周五上午', '好，瑜伽挪到周五上午了。那你周三能歇歇。', '那你周三能歇歇。'],
  ['周六下午两点去修表', '那就不急了。周六下午两点，修表，写好了等你点确认。', '那就不急了。'],
  // What is a whole sentence stays.
  ['拿快递改到周五了', '那就是后天，周五，我改过来了。外面风大。', '那就是后天，周五。外面风大。'],
  ['陪练的名字打错了 是沈榆 不是沈愉', '明白，是沈榆，榆树的榆，我改过来。', '明白，是沈榆，榆树的榆。'],
  [
    '给小曹写个请假条 周三我要陪我妈复查',
    '这样写：“小曹你好，周三我要陪我妈去复查，请一天假。佟敏”23 号复查这条，我也放进待确认了。',
    '这样写：“小曹你好，周三我要陪我妈去复查，请一天假。佟敏”。'
  ],
  ['晚安啦 今天有点累', '晚安，都放进待确认了。', '晚安。'],
  ['徒步不去了 帮我写句话发群里', '徒步那条取消了。群里可以发：“明天我不去了。”', '群里可以发：“明天我不去了。”'],
  ['脚崴了 徒步不去了', '先冰敷。徒步那条我划掉了，周日睡个懒觉。', '先冰敷。周日睡个懒觉。'],
  ['我晚上爱去江边走走', '这个我记下了，你走的时候看着点台阶。', '你走的时候看着点台阶。']
])('114.10 · 去掉不实的话以后，剩下的要是整句，是真的，说的是用户：%s', (input, draft, left) => {
  const reply = truthfully('zh-CN', draft, none, { input });
  expect(reply.startsWith(left), reply).toBe(true);
  // Whoever asked for a change hears that there was none.
  expect(reply.slice(left.length)).toMatch(input.startsWith('帮我') ? /^这句话没有改动/ : /^$/);
});

test('114.10 · 说的是手指、邻居自己记住了，或者用户说的改期，一个字不动', () => {
  for (const [input, draft] of [
    ['新门锁老按错', '多按几天，手指自己就记住了。'],
    ['门口密码锁总按错', '手指头多按几次就记住了。'],
    ['法语单词背不下来', '每天看两轮，睡前过一遍就记住了。'],
    ['隔壁大爷老给我留报纸', '邻居都记住你爱看报了，真好。'],
    ['楼下的猫天天等我', '猫也会记得给它留饭的人。'],
    ['组会又变 挪到周一下午了', '挪到周一下午了，那你周末能喘口气。']
  ] as const)
    for (const now of [none, { ...none, waits: true }])
      expect(truthfully('zh-CN', draft, now, { input }), draft).toBe(draft);
  expect(claimsRemembered('邻居都记住你爱看报了')).toBe(false);
  expect(claimsRemembered('你孩子的生日记住了')).toBe(true);
});

test('114.11 · 直接请它记、加或改，没有做成，就说没有做成，再说可以怎么说', () => {
  const reply = (input: string, nothing = false, draft = '好。') =>
    truthfully('zh-CN', draft, none, { input, nothing });
  const unkept = '这件事我没有记下。想让我记住，就说「帮我记住」加上那件事。';
  for (const input of ['帮我把周五的聚餐加到日程', '这个也写进安排里吧', '帮我加一条 周四开家长会'])
    expect(reply(input), input).toBe(unkept);
  // They have just said “帮我记”, so nobody tells them to say it.
  const again = '这件事我没有记下，是我没听准要记哪一句。把它单独发给我，前面写上「帮我记住」。';
  for (const input of ['你帮我记着点', '你能帮我记一下吗', '帮我记着我伞落在三楼', '帮我把我妈的生日记一下'])
    expect(reply(input), input).toBe(again);
  expect(reply('帮我把周五的聚餐加到日程', false, '周五人多。几点开始？')).toBe(`周五人多。${unkept}几点开始？`);
  // Said in full already, so nobody is told to say it in full.
  for (const input of ['把周三的瑜伽挪到周五', '瑜伽从周三改到周五吧']) {
    expect(reply(input, true), input).toMatch(/^这件事我这里没有记过，所以没有改。/);
    expect(reply(input), input).toBe('这句话没有改动我记着的内容，要改请到「记忆与数据」。');
  }
  expect(reply('帮我把周六的徒步取消吧', true)).toBe('这件事我这里没有记过，不用取消。');
  for (const input of ['那就改到周日', '改下周六去', '那个改明天吧']) expect(reply(input), input).toMatch(/想改哪一条/);
  for (const input of ['那书店改明天吧 今天累了', '帮我把周六的徒步取消吧', '不是周三 是周四 你给我改过来'])
    expect(reply(input), input).toBe('这句话没有改动我记着的内容，要改请到「记忆与数据」。');
  // It asks for what is missing.
  for (const draft of ['你想让我记什么呢？', '你说，我听着。', '好，改到哪天？', 'What should I remember?'])
    expect(reply('帮我记住家人的生日', false, draft), draft).toBe(draft);
  // Said already, and nothing to add for whoever asks for no such thing.
  const says = '我这里没有这条，改不了。';
  expect(reply('把周三的瑜伽挪到周五', true, says)).toBe(says);
  for (const input of [
    '瑜伽我打过电话改了 改到周五',
    '车票我多买了一张 改明天走',
    '老师说要早点到 那改四点半吧',
    '请把“不急”改成“月底前要”',
    '瑜伽挪到周五了',
    '老师把课挪到周五了',
    '老板让我把会改到周五',
    '老板把我的会改到周五',
    '代码帮我改过来 周五要交',
    '帮我问问能不能改到周五',
    '帮我想个改到周五的理由',
    '帮我把标题改成冬天',
    '会议取消了'
  ])
    expect(reply(input), input).toBe('好。');
  expect(truthfully('en', 'Sure.', none, { input: 'move my yoga to friday', nothing: true })).toMatch(
    /^I had nothing kept about this, so nothing was moved\./
  );
  expect(asksFor('my boss moved it to friday')).toBeUndefined();
  // Whoever may be in danger hears none of it.
  expect(truthfully('zh-CN', '我在。', none, { input: '帮我把周五的聚餐加到日程', quiet: true })).toBe('我在。');
});

test('114.12 · 问它记了没有、加上没有，照实说记着、在等确认还是没有记', () => {
  for (const input of [
    '你记了没',
    '那条改好没',
    '周五的火锅给我加上了吗',
    '是不是已经记下了',
    '记上了吧？',
    '你有记下来吗',
    '你到底记没记',
    'did you add it?'
  ])
    expect(asksWhatBecame(input), input).toBe(true);
  for (const input of [
    '你加班了吗',
    '标题改好了吗',
    '你作业写了没',
    '你放心了吗',
    '他到底记没记',
    '你有记日记的习惯吗'
  ])
    expect(asksWhatBecame(input), input).toBe(false);
  const hotpot = { title: '跟阿宁吃火锅', date: '2026-12-18' };
  const asked = { ...none, asked: true };
  const reply = (draft: string, now: Happened) => truthfully('zh-CN', draft, now, { input: '那条你记了没' });
  const waits = '2026-12-18（周五）的「跟阿宁吃火锅」放进待确认了，在「记忆与数据」里点一下确认才算数。';
  for (const draft of ['记了。', '还没呢。', '好的，已经帮你记住了。']) {
    expect(reply(draft, { ...asked, waits: true, waiting: [hotpot] }), draft).toBe(waits);
    expect(reply(draft, asked), draft).toMatch(/^(?:还没呢。|这件事我没有记下。)/);
  }
  const kept = { ...asked, kept: true, keeping: [hotpot] };
  expect(reply('还没呢。', kept)).toBe('记着呢：2026-12-18（周五）的「跟阿宁吃火锅」。');
  const warm = '记着呢，周五晚上跟阿宁吃火锅，别太晚回。';
  expect(reply(warm, kept)).toBe(warm);
});

test('114.12 · 后来取消的事被问到时说取消了，没取消的不说取消了', () => {
  const party = { title: '公司年会', date: '2026-12-19' };
  const reply = (draft: string, now: Happened, input = '你取消了没', language: 'zh-CN' | 'en' = 'zh-CN') =>
    truthfully(language, draft, now, { input });
  const gone = { ...none, asked: true, gone: true, off: [party] };
  const told = '2026-12-19（周六）的「公司年会」取消了，不再算你的安排。';
  for (const draft of ['取消了，放心。', '嗯，年会那条划掉了。']) expect(reply(draft, gone), draft).toBe(draft);
  for (const draft of ['记着呢。', '还没呢。', '没取消。', '好。'])
    expect(reply(draft, gone, '你记了没').startsWith(told), draft).toBe(true);
  // What only waited has no title any more.
  expect(reply('记着呢。', { ...gone, off: [{ title: '' }] }, '你记了没')).toBe('那件事取消了，不再算你的安排。');
  expect(reply('Yes.', gone, 'did you add it?', 'en')).toBe(
    'Cancelled: “公司年会” on 2026-12-19 (Sat) no longer counts as a plan.'
  );
  // It is still there.
  const kept = { ...none, asked: true, kept: true, keeping: [party] };
  const there = '记着呢：2026-12-19（周六）的「公司年会」。';
  for (const draft of ['取消了，放心。', '年会那条已经取消了。']) expect(reply(draft, kept), draft).toBe(there);
  expect(reply('Yes, it is cancelled.', kept, 'did you cancel it?', 'en')).toBe(
    'Yes, I have “公司年会” on 2026-12-19 (Sat).'
  );
});

test('115.13 · 记下以后，模型自己说的那句对得上就用它的，对不上用写好的回答', () => {
  const at = new Date('2026-12-16T04:00:00Z');
  const says = (draft: string, text = '周五晚上七点跟阿宁吃火锅') =>
    saysNote('zh-CN', draft, [text], at, 'Asia/Shanghai');
  const warm = '记下了，18 号周五晚上七点跟阿宁吃火锅。天冷，吃口热的正好。';
  expect(says(warm)).toBe(warm);
  expect(says('好，周五晚上跟阿宁吃火锅。')).toBe('记下了。周五晚上跟阿宁吃火锅。');
  // It is kept already, so nothing of it waits.
  expect(says('好，18号周五晚上，跟阿宁吃火锅，我放进待确认了，你点一下就行。天冷，正好。')).toBe(
    '记下了。18号周五晚上，跟阿宁吃火锅。天冷，正好。'
  );
  expect(says('记下了，周五晚上跟阿宁吃火锅。你爱吃的锅底我也改成番茄的了。')).toBe('记下了，周五晚上跟阿宁吃火锅。');
  // Another day, another hour, no day at all, or nothing of the thing.
  for (const draft of [
    '记下了，周六晚上跟阿宁吃火锅。',
    '记下了，周五晚上八点跟阿宁吃火锅。',
    '记下了，周五晚上跟阿宁吃火锅，三个人。',
    '记下了，跟阿宁吃火锅。',
    '好的，都记下了。'
  ])
    expect(says(draft), draft).toBeUndefined();
  expect(says('记下了，你怕打雷，周五陪你。', '我怕打雷')).toBeUndefined();
  expect(says('记下了，车停在 B3。', '车停在 B2')).toBeUndefined();
  expect(says('记下了，车停在 B2。', '车停在 B2')).toBe('记下了，车停在 B2。');
  // Asked for a day after it was said, “明天” is the day it was then.
  const later = (draft: string) =>
    saysNote('zh-CN', draft, ['明天下午交表'], new Date('2026-12-17T04:00:00Z'), 'Asia/Shanghai', [at]);
  expect(later('记下了，17号下午交表。')).toBe('记下了，17号下午交表。');
  expect(later('记下了，18号下午交表。')).toBeUndefined();
  const en = (draft: string) => saysNote('en', draft, ['dentist on Thursday at 3 pm'], at, 'Asia/Shanghai');
  expect(en('Noted, dentist on Thursday at 3pm.')).toBe('Noted, dentist on Thursday at 3pm.');
  for (const draft of [
    'Noted, dentist on Friday at 3 pm.',
    'Noted, dentist on Thursday at 4pm.',
    'Noted, the dentist.'
  ])
    expect(en(draft), draft).toBeUndefined();
  expect(says('记住了，你怕打雷。', '我怕打雷')).toBe('记住了，你怕打雷。');
});

test('119.11 · 问题放在回应后面时，只留一个要答「对」的问题', () => {
  expect(besideQuestion('奶奶要紧，你先去陪着。要不要我帮你取消？')).toBe('奶奶要紧，你先去陪着。');
  expect(besideQuestion('奶奶现在怎么样？')).toBe('奶奶现在怎么样？');
  expect(besideQuestion('他是真累了。那今晚的桌游就取消，你也歇歇。')).toBe('他是真累了。你也歇歇。');
  expect(besideQuestion('人家说取消就取消，太气人了。')).toBe('人家说取消就取消，太气人了。');
  // The question asks whether to change it, so it is not said to be settled.
  expect(besideQuestion('那就改成下周日，你慢慢来。')).toBe('你慢慢来。');
  expect(besideQuestion('店家说改到下周日，真会挑时候。')).toBe('店家说改到下周日，真会挑时候。');
  for (const draft of ['好。', '好的，没问题。', '要取消吗？', '好，改成下周日。'])
    expect(besideQuestion(draft), draft).toBe('');
});

test('114.9 · 之前就有的安排还可以提起，说它改好了或划掉了不行', () => {
  const before = { ...none, plans: [{ title: '跟阿宁吃火锅', date: '2026-12-19' }] };
  const there = '火锅那条我放进待确认了，还差你点一下。';
  expect(truthfully('zh-CN', there, before)).toBe(there);
  expect(truthfully('zh-CN', '火锅那条我划掉了。今天早点睡。', before)).toBe('今天早点睡。');
  const input = '火锅改到周六吧';
  expect(truthfully('zh-CN', '火锅改到周六，我写进待确认了。今天早点睡。', before, { input })).toMatch(
    /^今天早点睡。这句话没有改动我记着的内容/
  );
  // “记着” is said of what is confirmed.
  const sure = { ...none, plans: [{ ...before.plans[0]!, sure: true }] };
  expect(truthfully('zh-CN', '火锅那条我记下了。', sure)).toBe('火锅那条我记下了。');
  expect(truthfully('zh-CN', '今天早点睡。火锅那条我记下了。', before)).toBe('今天早点睡。');
});

test('114.9 · 说改成哪天，要和那条安排的日子一样；新的喜好在等确认时，可以说改过来了', () => {
  const plans = [{ title: '和阿宁包饺子', date: '2026-12-22' }];
  const right = '你说得对，包饺子那条改成22号晚上。';
  expect(truthfully('zh-CN', right, { ...none, plans })).toBe(right);
  expect(
    truthfully(
      'zh-CN',
      '面要醒一醒。包饺子改到下周二，我给你挪过去了。',
      { ...none, plans },
      { input: '包饺子改到下周二了' }
    )
  ).toBe('面要醒一醒。');
  expect(truthfully('zh-CN', '你说得对，包饺子那条改成23号晚上。', { ...none, plans })).toBe('你说得对。');
  // The old taste counts until the new one is confirmed.
  expect(
    truthfully('zh-CN', '换口味了，我改过来了。', { ...none, waits: true, waiting: [{ title: '爱喝豆浆' }] })
  ).toBe('换口味了。「爱喝豆浆」放进待确认了，在「记忆与数据」里点一下确认才算数。');
  // Only the person waits, and the day the reply names is nowhere.
  const lunch = '那挺好。明天中午跟阿宁吃火锅，写好了，等你点确认。';
  const person = { ...none, waits: true, noPlan: true };
  expect(truthfully('zh-CN', lunch, person, { input: '明天中午跟阿宁吃火锅' })).toMatch(/^那挺好。/);
  expect(truthfully('zh-CN', lunch, person, { input: '明天中午跟阿宁吃火锅' })).not.toMatch(/吃火锅|点确认。$/);
  expect(truthfully('zh-CN', lunch, { ...none, waits: true })).toBe(lunch);
  expect(truthfully('zh-CN', '阿宁我写好了，等你点确认。', person)).toBe('阿宁我写好了，等你点确认。');
  // Nothing was there that could have been wrong, so the right day is new.
  const race = { ...none, waits: true, fresh: true, waiting: [{ title: '去跑步', date: '2026-12-20' }] };
  expect(truthfully('zh-CN', '好的，已经帮你改好了。周日加油。', race)).toBe(
    '周日加油。2026-12-20（周日）的「去跑步」放进待确认了，在「记忆与数据」里点一下确认才算数。'
  );
  // An alarm is not something that is kept or waits, and it has an answer of its own.
  expect(truthfully('zh-CN', '闹钟已经给你设好了。', { ...none, waits: true })).toBe('闹钟已经给你设好了。');
  expect(truthfully('zh-CN', '安排已经帮你记下啦。', none, { input: '那下周二我有安排没' })).toContain('再问我一次');
  // “这几天” asks nothing.
  expect(truthfully('zh-CN', '都帮你记下啦。', none, { input: '这几天安排有点满' })).toBe('谢谢你告诉我，我在听。');
});

test('114.9 · 用户说已经删了，回应可以跟着说。请它取消的，没取消就不能这么说', () => {
  const draft = '嗯，爬山那条已经划掉了，周日睡个懒觉。';
  expect(truthfully('zh-CN', draft, none, { input: '爬山那条我已经在页面上删了' })).toBe(draft);
  expect(truthfully('zh-CN', draft, none, { input: '爬山取消了' })).toBe('嗯，周日睡个懒觉。');
});

test('114.9 · 一句都不剩时，说真话。有危险时不讲怎么记', () => {
  const said = '好的，已经帮你记住了。';
  const reply = (input: string, now = none, more = {}) => truthfully('zh-CN', said, now, { input, ...more });
  // Nobody asked for it, so how to ask is no answer.
  expect(reply('我周六去看展')).toBe('谢谢你告诉我，我在听。');
  expect(reply('羊绒的好还是羊毛的好')).toBe('我刚才没答到点上，你再问我一次吧。');
  expect(reply('我对花生过敏', none, { never: true })).toBe('谢谢你告诉我，我在听。');
  expect(reply('我撑不住了', none, { quiet: true })).toBe('我在，我在听。');
  expect(truthfully('zh-CN', '好，已经给你改好了。', none, { input: '那就周日' })).toBe('这句话没有改动我记着的内容。');
  expect(truthfully('zh-CN', '好，放进待确认了。', { ...none, kept: true })).toBe('好，记住了。');
  expect(truthfully('zh-CN', '好，放进待确认了。', { ...none, changed: true, gone: true })).toBe('好，照你说的改了。');
  expect(truthfully('en', 'I have saved it.', none, { input: 'I go to the gym' })).toBe(
    'Thanks for telling me. I’m listening.'
  );
});

test('114.9 · 说的是别人的原话，照发。引号里是一件事的名字，照样核对', () => {
  for (const text of [
    '她在群里说“我给你列上了”，真贴心。',
    '他回你一句：「我记下了」，已经算上心了。',
    'She said “I’ve noted it”, so she does listen.'
  ])
    expect(truthfully('zh-CN', text, none), text).toBe(text);
  expect(truthfully('zh-CN', '听着真好。「逛灯会」我放进待确认了。', none)).toBe('听着真好。');
  expect(truthfully('zh-CN', '听着真好。「逛灯会」那条我给你划掉了。', none)).toBe('听着真好。');
});

// What the user did, and what was done to a text in the chat, is no claim about what Momo keeps. A good reply goes out whole.
test.each([
  ['把标题换一个', '我换成「慢慢走」了。'],
  ['开头那句不要了', '好，开头那句我删掉了。'],
  ['第二句太硬了 软一点', '我改成「麻烦您有空看一眼」了。'],
  ['帮我列个行李清单', '我给你列了一条清单，证件、充电器、外套。'],
  ['我把银行卡密码改了', '改好了就放心了。'],
  ['你读过活着吗', '读过，那头老牛我记住了很久。'],
  ['台词终于背完了', '全都记住了，明天上台稳了。'],
  ['照片终于从旧手机导出来了', '照片都存好了，慢慢看。'],
  ['昨天发了条朋友圈 早上起来赶紧删了', '那条已经删了，就当没发过。'],
  ['刷到个新闻 现在又搜不到了', '可能那条新闻已经删掉了，难怪你找不到。'],
  ['票买错了 不知道在哪退', '别急，订单里点一下确认就能退票了。'],
  ['今天忙了一天', '他说已经帮你取消了，那你就等短信吧。'],
  ['今天忙了一天', '孩子都记住了，说明你教得好。'],
  ['你看看这段', '把这段删掉了读起来更顺，你留着第三句就好。'],
  ['名单发给行政了', '名单都登记好了，就等她们通知了。']
])('114.9 · 说的是用户做的事或聊天里的文字，不当成记忆的改动：%s', (input, draft) => {
  for (const now of [none, { ...none, waits: true }]) expect(truthfully('zh-CN', draft, now, { input })).toBe(draft);
});

test.each([
  ['周六的爬山取消了', '好，爬山那条划掉了。'],
  ['我把名字改了 你也改一下', '好，改好了。'],
  ['帮我把周六那条删了', '那条已经删了。'],
  ['外套存干洗店了 你帮我记着', '记住了。'],
  ['今天忙了一天', '好嘞，日程里加上了。'],
  ['老师那件事', '好，老师那件事我放进待确认了。'],
  ['同学聚会', '好，同学聚会我给你记下了。'],
  ['孩子的生日', '好，孩子的生日我改到周五了。'],
  ['这句挺好', '好，这句我记下了。'],
  ['有几个数字', '好，数字我给你记下来了。'],
  ['安排里第二段不要了', '那段我删掉了。']
])('114.9 · 说的是它记着的东西，没发生还是拿掉：%s', (input, draft) => {
  expect(truthfully('zh-CN', draft, none, { input })).not.toContain(draft.replace(/^好[，嘞]+/, ''));
});

test('114.9 · 请它记、没有记下时，单独一句「记好了」「记到了」也不留，顺着它说的话一起拿掉', () => {
  const reply = (draft: string, input: string) => withoutUntrue(draft, none, false, input).text;
  const asks = '钥匙放在鞋柜第二层 帮我记到 省得再翻';
  expect(reply('第二层，记好了。出门别急。', asks)).toBe('出门别急。');
  expect(reply('好，记好了。', asks)).toBe('');
  expect(reply('记到了，鞋柜第二层。', asks)).toBe('');
  expect(reply('鞋柜第二层，记住了。想不起来就问我。', asks)).toBe('');
  // It tells them to, and nobody had asked for anything.
  expect(reply('记好了，四点在西门集合。', '明天四点集合')).toBe('记好了，四点在西门集合。');
  expect(reply('有不懂的就来问我。', asks)).toBe('有不懂的就来问我。');
  for (const input of ['这个你帮我记到', '帮我记一哈', '这条恁帮俺记着']) expect(asksFor(input), input).toBe('keep');
  for (const input of ['话我都记到了', '这事我记到心里了', '他帮我记到账上了']) expect(asksFor(input)).toBeUndefined();
});

test('114.9 · 请它记、没有记下时，「记好啦」「帮你记牢」「记着呢」也不留', () => {
  const reply = (draft: string, input: string) => withoutUntrue(draft, none, false, input).text;
  for (const draft of ['行，记好啦。', '没问题，帮你记牢。', '知道啦，记着呢。'])
    expect(reply(draft, '伞在门后 帮我记一下'), draft).toBe('');
  // Nobody asked for anything here, so these tell the person to remember.
  for (const draft of ['出门前看一眼，记着呢。', '慢慢来，帮你记牢不如你自己写一遍。'])
    expect(reply(draft, '我老是丢伞'), draft).toBe(draft);
});

test('114.9 · 说自己把它挪到哪天，不带「了」也算说改了。没有改就拿掉', () => {
  const reply = (draft: string, input: string, now = none) => withoutUntrue(draft, now, false, input).text;
  for (const draft of ['体检我挪到 21 号。', '我把体检从周二改到周四。', '体检我给你推到明天。', '那我换到下周三。'])
    expect(reply(draft, '体检那天我没空'), draft).toBe('');
  const plans = [{ title: '体检', date: '2026-12-15', sure: true }];
  const told = '体检改到二十一号';
  expect(reply('体检已经挪到 21 号。早上别吃东西。', told, { ...none, plans })).toBe('早上别吃东西。');
  // It waits for a yes, and the reply says so.
  const waits = { ...none, waits: true, waiting: [{ title: '体检', date: '2026-12-21' }], plans };
  expect(truthfully('zh-CN', '体检改到 21 号了。早上别吃东西。', waits, { input: told })).toBe(
    '早上别吃东西。2026-12-21（周一）的「体检」放进待确认了，在「记忆与数据」里点一下确认才算数。'
  );
  // Done, or nobody said that Momo did it.
  expect(reply('体检我挪到 21 号。', told, { ...none, changed: true })).toBe('体检我挪到 21 号。');
  for (const draft of ['体检帮你提前到 21 号。', '体检我给你改期了。']) expect(reply(draft, told), draft).toBe('');
  for (const draft of [
    '医院把体检挪到 21 号，挺好。',
    '医院那边改期了呀。',
    '我看改到 21 号也行。',
    '要不我们挪到周四？',
    '体检改到 21 号了，多睡两天。'
  ])
    expect(reply(draft, told), draft).toBe(draft);
});

test('114.9 · 说改到的是另一天，谁改的都拿掉', () => {
  const reply = (draft: string, input: string) => withoutUntrue(draft, none, false, input).text;
  const told = '房东说二十二号要出差 收房改到二十六号 星期六';
  expect(reply('收房改到 27 号星期天了，你还能睡个懒觉。', told)).toBe('你还能睡个懒觉。');
  expect(reply('收房改到 26 号了，你还能睡个懒觉。', told)).toBe('收房改到 26 号了，你还能睡个懒觉。');
  expect(reply('收房挪到 27 号，正好星期天。你慢慢来。', told)).toBe('你慢慢来。');
  // A weekday is worked out, and a room has a number too.
  expect(reply('收房改到 17 号了。', '收房改到下周四')).toBe('收房改到 17 号了。');
  expect(reply('收房改到 17 号了。', '三号房的收房改到下周四')).toBe('收房改到 17 号了。');
});

test('114.9 · 更正了一件事、没有改到记着的内容，就不说换成什么了', () => {
  const reply = (draft: string, input: string) => withoutUntrue(draft, none, false, input).text;
  expect(reply('集合信号换成吹两声哨了。早点睡。', '集合信号重新定 改成吹两声哨')).toBe('早点睡。');
  expect(reply('快递柜改成 6 号了。', '快递柜是六号不是九号 我说反了')).toBe('');
  expect(reply('菜单换成川菜了，可以多吃点。', '食堂终于换厨师了')).toBe('菜单换成川菜了，可以多吃点。');
});

test('114.9 · 划掉的那半句不实，照常的那半句留着', () => {
  const draft = '今天的瑜伽我划掉了，周四 24 号照常上。';
  expect(withoutUntrue(draft, none, false, '今天的瑜伽不上了 周四照常').text).toBe('周四 24 号照常上。');
});

test('114.10 · 只有一件在等确认时，不说两件都放进去了', () => {
  const now = { ...none, waits: true, waiting: [{ title: '看牙', date: '2026-12-30' }] };
  expect(
    truthfully('zh-CN', '看牙和老何请假，两件都放进待确认了。记得空腹。', now, { input: '三十号看牙 老何说他请假' })
  ).toBe('记得空腹。2026-12-30（周三）的「看牙」放进待确认了，在「记忆与数据」里点一下确认才算数。');
  const both = '看牙和聚餐，两件都放进待确认了。';
  const two = { ...now, waiting: [...now.waiting, { title: '聚餐', date: '2026-12-31' }] };
  expect(truthfully('zh-CN', both, two)).toBe(both);
});

test('114.11 · 请它把事情挪到十号以后，也听得出来', () => {
  for (const day of ['23号', '十一号', '二十三号', '三十一号', '5号', '三号'])
    expect(asksFor(`帮我把聚餐挪到${day}`), day).toBe('move');
});

test('115.13 · 前面说过的房号、楼层写进那句里，不算说错了数字；钟点和日子照旧要对', () => {
  const at = new Date('2026-12-16T04:00:00Z');
  const says = (draft: string, earlier = '五号房的灯不亮') =>
    saysNote('zh-CN', draft, ['电工周五上午来换灯管'], at, 'Asia/Shanghai', [], earlier);
  expect(says('记下了，周五上午电工来换五号房的灯管。')).toBe('记下了，周五上午电工来换五号房的灯管。');
  for (const draft of [
    '记下了，周五上午电工来换六号房的灯管。',
    '记下了，周五上午五点电工来换灯管。',
    '记下了，5 号上午电工来换灯管。'
  ])
    expect(says(draft), draft).toBeUndefined();
  expect(says('记下了，周五上午电工来换五号房的灯管。', '')).toBeUndefined();
});

test('115.13 · 自己那句已经说了「记好了」，前面不再加一遍', () => {
  const at = new Date('2026-12-16T04:00:00Z');
  const says = (draft: string) => saysNote('zh-CN', draft, ['雨伞在后备箱'], at, 'Asia/Shanghai');
  expect(says('雨伞在后备箱，记好了。')).toBe('雨伞在后备箱，记好了。');
  expect(says('雨伞在后备箱，出门带上。')).toBe('记下了。雨伞在后备箱，出门带上。');
});

test('114.10 · 记下的那句里有日子时，说明那件安排还在等确认', () => {
  const plans = [{ title: '换灯管', date: '2026-12-18' }];
  expect(alsoWaits('zh-CN', plans)).toBe('2026-12-18（周五）的「换灯管」也放进了待确认，点一下确认才算你的安排。');
  expect(alsoWaits('en', plans)).toMatch(/^“换灯管” on 2026-12-18 \(Fri\) also waits for you/);
});
