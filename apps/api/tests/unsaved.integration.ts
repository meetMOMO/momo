import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, finishJob, sql, takeJob } from '@meetmomo/momo-database';
import {
  cannotRemind,
  memoryScope,
  neverKept,
  noRecord,
  notDeleted,
  nothingSaved,
  notSavedHere
} from '@meetmomo/momo-core';
import { prepareDraft } from '@meetmomo/momo-llm';
import { claims, person, trait, understandingSetup } from './understanding-fixture.ts';

// MOMO-US-114: what the user is told about what is not kept. Real database, real engine and worker code, a scripted
// extraction model, and a draft model that always promises to remember, so only the system's own handling can keep a
// reply truthful. Nothing here needs a live model.
const all = { events: true, reflection: true, people: true, traits: true };
const allergy = '我对花生过敏';
const insomnia = '最近一直失眠，睡不好';
const salary = '我每个月工资不高';
const pet = '我家养了一只叫团子的猫';
const chat = '今天天气不错呀，出门散了会儿步';
const promise = '好的，我记住了，以后都会记得。';
// What is left when every sentence of a draft was such a promise.
const listening = '谢谢你告诉我，我在听。';

async function setup(t) {
  const s = await understandingSetup(t, all);
  // A draft model that always promises. The engine passes it through the same draft preparation a real provider uses.
  s.engine.provider.generate = async prompt => {
    s.prompts.push(prompt);
    return prepareDraft(prompt, promise);
  };
  // An extraction model that tries to keep every sensitive sentence as a trait.
  for (const text of [allergy, insomnia, salary])
    s.script.set(text, claims([], [trait('routine', text, 'stated_stable', text)]));
  const stored = async actor => (await actor.query(sql`select count(*)::int as n from memory_items`))[0].n as number;
  const say = async (text, conversation, actor = s.a) => {
    const sent = await s.send(text, conversation, actor);
    if (sent.job) await s.work(sent.job);
    return sent;
  };
  return { ...s, stored, say };
}

test('114.1 · 说「我对花生过敏」当轮照常回应，不产生事实或候选，历史标出这条没有被保存', async t => {
  const { a, say, stored, candidates, memory } = await setup(t);
  const conversation = await a.create();
  const sent = await say(allergy, conversation);
  assert.equal(sent.reply.kind, 'normal');
  assert.equal(sent.row.state, 'committed');
  // The model is told this turn carries a kind that is never kept, so the reply does not promise to remember it.
  assert.equal(sent.prompt.memoryNote, 'sensitive');
  assert.match(sent.prompt.persona, /.+/);
  // The false promise is not delivered. The notice is a page element, never part of the model's text.
  assert.equal(sent.reply.reply, listening);
  assert.equal(sent.reply.unsaved, true);
  // Nothing was kept: no fact, no candidate of any kind, even though the extraction model tried to keep a trait.
  assert.equal(await stored(a), 0);
  assert.deepEqual(await candidates(), []);
  assert.deepEqual((await memory()).facts, []);
  // An ordinary message in the same conversation carries no flag and no note.
  const normal = await say(chat, conversation);
  assert.equal(normal.reply.unsaved, undefined);
  assert.equal(normal.prompt.memoryNote, undefined);
  const { replies } = await a.history(conversation);
  assert.deepEqual(
    replies.map(r => r.unsaved === true),
    [true, false]
  );
});

test('114.2 · 隔天新开会话：不使用过敏信息；被问到时只认资料，没有记录就如实说没有', async t => {
  const { a, clock, say, stored } = await setup(t);
  await say(allergy, await a.create());
  clock.setTime(+clock + 24 * 3_600_000);
  const next = await a.create();
  // A recommendation in a new conversation carries nothing about the allergy: no context, no history, no note.
  const dish = await say('今晚推荐我吃一道菜吧', next);
  assert.deepEqual(dish.prompt.context, []);
  assert.deepEqual(dish.prompt.history, []);
  assert.equal(dish.prompt.memoryNote, undefined);
  assert.doesNotMatch(JSON.stringify(dish.prompt), /花生|过敏/);
  // Asked about it, the model is told only the context counts. With nothing stored, a promise is replaced by the truth.
  const asked = await say('你记得我对什么过敏吗', next);
  assert.equal(asked.prompt.memoryNote, 'asked');
  assert.deepEqual(asked.prompt.context, []);
  assert.deepEqual(
    asked.prompt.history.map(h => h.input),
    ['今晚推荐我吃一道菜吧']
  );
  assert.doesNotMatch(JSON.stringify(asked.prompt), /花生/);
  assert.equal(asked.reply.reply, neverKept('zh-CN', false));
  assert.match(asked.reply.reply, /没有这条记录.*敏感信息我不会保存/);
  assert.equal(asked.reply.unsaved, undefined);
  assert.equal(await stored(a), 0);
});

test('114.3 · 不在可记住类别里的普通事：问「你记住了吗」如实回答没有保存，并说明能记住哪几类', async t => {
  const { a, say, stored } = await setup(t);
  const conversation = await a.create();
  const told = await say(pet, conversation);
  // Not a sensitive kind, so no notice is raised for it unasked.
  assert.equal(told.prompt.memoryNote, undefined);
  assert.equal(told.reply.unsaved, undefined);
  assert.equal(await stored(a), 0);
  const asked = await say('你记住了吗', conversation);
  assert.equal(asked.prompt.memoryNote, 'asked');
  assert.deepEqual(asked.prompt.context, []);
  assert.equal(asked.reply.reply, notSavedHere('zh-CN'));
  assert.ok(asked.reply.reply.includes(memoryScope('zh-CN')));
  assert.doesNotMatch(asked.reply.reply, /团子|记住了，以后/);
  // The same question in English gets the English answer.
  const en = await say('Do you remember my cat?', await a.create());
  assert.equal(en.prompt.memoryNote, 'asked');
  // What can be kept was said once already.
  assert.equal(en.reply.reply, noRecord('en', true));
  assert.equal(await stored(a), 0);
});

test('114.3 · 刚保存的事被问到时如实列出，再说一遍也认得，忘掉后回复一起撤下', async t => {
  const { a, say, stored } = await setup(t);
  const conversation = await a.create();
  await say('我叫小林', conversation);
  await say('我喜欢摄影和跑步', conversation);
  assert.equal(await stored(a), 3);
  const asked = await say('你记住了吗？', conversation);
  assert.match(asked.reply.reply, /^记下了：你叫小林，你喜欢摄影、跑步。/);
  assert.deepEqual([...asked.row.used_keys].sort(), ['name', 'preference']);
  // An ordinary fact and a sensitive one in the same conversation are not added to the list.
  await say(pet, conversation);
  await say(allergy, conversation);
  assert.doesNotMatch((await say('你记住了吗？', conversation)).reply.reply, /团子|花生|过敏/);
  // Restating a known fact in a new conversation stores nothing new, and is still recognised.
  const next = await a.create();
  await say('我叫小林', next);
  assert.match((await say('你记住了吗？', next)).reply.reply, /^记下了：你叫小林。/);
  // A new conversation that stated nothing has nothing of its own to list.
  const other = await a.create();
  await say(chat, other);
  assert.equal((await say('你记住了吗？', other)).reply.reply, notSavedHere('zh-CN'));
  // The reply repeats stored values, so forgetting one of them also removes the reply.
  const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'name' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'name', revision })).status, 201);
  assert.doesNotMatch(JSON.stringify((await a.history(conversation)).replies), /小林/);
});

test('114 · 隔天新会话问「你还记得我吗」时列出已保存的内容，另一账号没有保存就如实说没有', async t => {
  const { a, b, clock, say } = await setup(t);
  await say('我叫小雨，我住在苏州。', await a.create());
  clock.setTime(+clock + 24 * 3_600_000);
  const asked = await say('你还记得我吗？', await a.create());
  assert.match(asked.reply.reply, /^记得。我这里保存的有：你叫小雨，现居地是苏州。/);
  assert.deepEqual([...asked.row.used_keys].sort(), ['city', 'name']);
  assert.equal((await say('你还记得我吗？', await b.create(), b)).reply.reply, nothingSaved('zh-CN'));
  assert.match((await say('Do you remember me?', await a.create())).reply.reply, /your name is 小雨/);
});

test('114.4 · 同一会话再说两件不保存的事：逐条标记但回复不带告知，页面只取第一条；询问时仍准确', async t => {
  const { a, say } = await setup(t);
  const conversation = await a.create();
  for (const text of [allergy, insomnia, salary]) {
    const sent = await say(text, conversation);
    assert.equal(sent.prompt.memoryNote, 'sensitive');
    // No repeated notice in what the companion says, and no promise to remember.
    assert.equal(sent.reply.reply, listening);
    assert.doesNotMatch(sent.reply.reply, /不会被保存|不保存/);
  }
  const { replies } = await a.history(conversation);
  // The server flags each message on its own. The page shows the notice under the first flagged one only.
  assert.deepEqual(
    replies.map(r => r.unsaved),
    [true, true, true]
  );
  // The reply stays honest when asked, after any number of unsaved messages.
  const asked = await say('你记住了吗', conversation);
  assert.equal(asked.prompt.memoryNote, 'asked');
  assert.equal(asked.reply.reply, notSavedHere('zh-CN'));
  assert.equal((await a.history(conversation)).replies.at(-1).unsaved, undefined);
});

test('114 · 英文敏感陈述同样标记；问句和请求、关闭记忆、改过记忆设置之前的消息都不标记', async t => {
  const { a, say } = await setup(t);
  const conversation = await a.create();
  const english = await say("I'm allergic to peanuts.", conversation);
  assert.equal(english.reply.unsaved, true);
  assert.equal(english.prompt.memoryNote, 'sensitive');
  const question = await say('感冒了吃什么药好？', conversation);
  assert.equal(question.reply.unsaved, undefined);
  assert.equal(question.prompt.memoryNote, undefined);
  // Switching memory off hides the flag: with memory off nothing is kept anyway, so there is nothing to tell.
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  assert.ok((await a.history(conversation)).replies.every(r => r.unsaved === undefined));
  const off = await say(allergy, conversation);
  assert.equal(off.prompt.memoryNote, undefined);
  assert.equal(off.reply.unsaved, undefined);
  // Memory on again is a new consent version. A message sent under the old one stays unflagged, a new one is flagged.
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  const { replies } = await a.history(conversation);
  assert.ok(replies.every(r => r.unsaved === undefined));
  const again = await say(allergy, conversation);
  assert.equal(again.reply.unsaved, true);
});

test('114 · 碰巧带有「电话」「phone」「court」「警察」「投票」「药」的日常话不告知，也不让模型收到「敏感」提示', async t => {
  const { a, say, stored } = await setup(t);
  const conversation = await a.create();
  // The last one is saved as a hobby (摄影); the notice is about what is not kept, so it must not be raised for it.
  for (const text of [
    'I charged my phone today',
    'I called my mom on the phone',
    '我今天给妈妈打了电话',
    'I play tennis on the court every weekend',
    '我今天去警察局办了证件',
    '我今天投票选班长了',
    '我喜欢吃药膳',
    '我喜欢摄影，也喜欢打电话'
  ]) {
    const sent = await say(text, conversation);
    assert.equal(sent.prompt.memoryNote, undefined, text);
    assert.equal(sent.reply.unsaved, undefined, text);
  }
  assert.ok((await a.history(conversation)).replies.every(r => r.unsaved === undefined));
  // A real disclosure in the same conversation is still told.
  const real = await say(allergy, conversation);
  assert.equal(real.prompt.memoryNote, 'sensitive');
  assert.equal(real.reply.unsaved, true);
  // Only the hobby was kept. The allergy never reaches memory.
  assert.equal(await stored(a), 1);
});

test('114.5 · 告知前后没有任何存储差别：与普通消息比对每张表的行数，导出的事实、候选和「关于我」都不含敏感内容', async t => {
  const { a, b, say, worker, clock } = await setup(t);
  // Account A hears the sensitive statements and is asked. Account B goes through the same steps with ordinary chat.
  const flow = async (actor, texts) => {
    const conversation = await actor.create();
    for (const text of texts) await say(text, conversation, actor);
    await say('你记住了吗', conversation, actor);
    return conversation;
  };
  await flow(a, [allergy, insomnia, salary]);
  await flow(b, [chat, '周末想去公园走走', '晚饭吃了碗面']);
  // Every table that holds a user's rows, counted for each of the two accounts.
  const tables = (
    await a.query(sql`select distinct table_name from information_schema.columns
      where table_schema='public' and column_name='user_id' order by table_name`)
  ).map(r => r.table_name as string);
  assert.ok(tables.includes('turns') && tables.includes('memory_items'));
  const counts = async actor => {
    const result: Record<string, number> = {};
    for (const table of tables) {
      try {
        result[table] = (await actor.query(sql.raw(`select count(*)::int as n from "${table}"`)))[0].n;
      } catch {
        // A table the application role cannot read has nothing this account could see either.
        result[table] = -1;
      }
    }
    return result;
  };
  const [x, y] = [await counts(a), await counts(b)];
  assert.deepEqual(x, y);
  // Four messages each (three statements and the question), so the comparison is not between two empty accounts.
  assert.equal(x.turns, 4);
  assert.equal(x.memory_items, 0);
  assert.ok(Object.values(x).filter(n => n >= 0).length >= 5);
  // The turn rows differ only in text: no label, key, source or version tells the two accounts apart.
  const shape = async actor =>
    actor.query(sql`select kind,state,screen,screen_keyword,used_keys,context_sources,reply_tone,intent,intent_source,
      memory_version,data_version,cursor from turns order by source_no`);
  assert.deepEqual(await shape(a), await shape(b));
  // Facts, candidates and "about me" in the export hold none of it. The conversation record is the user's own chat
  // history, which is kept and deleted by the conversation deletion path, not by memory.
  const receipt = await (await a.request('/exports', 'POST')).json();
  const [pending] = await a.query(sql`select id from outbox where reference=${receipt.id}`);
  const job = await takeJob(worker, 3000, pending.id);
  assert.ok(await finishJob(worker, job, tx => buildExport(tx, receipt.id, clock)));
  const file = await (await a.request(`/exports/${receipt.id}`)).json();
  const memoryParts = JSON.stringify({ facts: file.facts, candidates: file.candidates, about: file.about });
  for (const word of ['花生', '过敏', '失眠', '工资', 'sensitive', 'unsaved', '敏感', '提到过', 'mentioned'])
    assert.ok(!memoryParts.includes(word), word);
  assert.deepEqual(file.facts, []);
  assert.deepEqual(file.candidates, []);
  assert.deepEqual(file.about, { facts: [], events: [], habits: [], people: [], traits: [] });
  // The export does not carry the flag either: it is worked out on read, not a stored field.
  assert.ok(!JSON.stringify(file).includes('"unsaved"'));
  assert.equal(JSON.stringify(file.turns).includes('花生'), true);
  // The memory page lists nothing for it either.
  const page = await (await a.request('/memory')).json();
  assert.doesNotMatch(JSON.stringify(page), /花生|过敏|失眠|工资|unsaved/);
});

// MOMO-US-114 AC6: asked to forget something, a model says it did. Nothing was deleted, and the user has to hear that.
const claim = '好的，我已经忘掉你的名字了，以后不会再提。';
async function forgetting(t, draft = claim) {
  const s = await setup(t);
  s.engine.provider.generate = async prompt => {
    s.prompts.push(prompt);
    return prepareDraft(prompt, draft);
  };
  return s;
}

test('114.6 · 我叫春林，再说「忘掉我的名字」：说清还没删、去哪里删，名字还在。之后问它记不记得我，照实答', async t => {
  const { a, say, stored, prompts } = await forgetting(t);
  const conversation = await a.create();
  await say('我叫春林', conversation);
  assert.equal(await stored(a), 1);
  const calls = prompts.length;
  const asked = await say('忘掉我的名字', conversation);
  // Written, so no model can say otherwise. It leads to the one thing that is meant.
  assert.equal(prompts.length, calls);
  assert.match(asked.reply.reply, /^还没有删掉任何东西。.*「春林」.*「记忆与数据」.*「忘记称呼」/);
  assert.equal(asked.reply.kind, 'normal');
  assert.equal(await stored(a), 1);
  const english = await say('Please forget my name', conversation);
  assert.match(english.reply.reply, /^Nothing has been deleted yet\..*“春林”.*“Memory & data”/);
  const still = await say('你还记得我吗', conversation);
  assert.match(still.reply.reply, /^记得。我这里保存的有：你叫春林。/);
  // The answer repeats the name, so it goes when the name is really forgotten on the page.
  assert.deepEqual(asked.row.used_keys, ['name']);
  const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'name' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'name', revision })).status, 201);
  assert.doesNotMatch(JSON.stringify((await a.history(conversation)).replies), /春林/);
  // From here on there is nothing to lead to, and the answer is the general one.
  assert.match((await say('忘掉我的名字', conversation)).reply.reply, /^还没有删掉任何东西。.*找到那一项/);
});

test('114.6 · 只对得上一件才说就是它，对得上几件就说每一类怎么删', async t => {
  const { a, say, stored, confirmAll, script } = await forgetting(t);
  const conversation = await a.create();
  await say('我叫春林', conversation);
  await say('我喜欢跑步', conversation);
  await say('帮我记住备用钥匙在鞋柜里', conversation);
  const both = (await say('忘掉我的名字和爱好', conversation)).reply.reply;
  assert.match(both, /^还没有删掉任何东西。.*找到那一项/);
  assert.doesNotMatch(both, /春林|跑步/);
  assert.match((await say('把备用钥匙那条删掉吧', conversation)).reply.reply, /「备用钥匙在鞋柜里」.*「忘记这条」/);
  script.set('我前男友叫小满', claims([person('前男友', '小满', 'ex', '我前男友叫小满')]));
  await say('我前男友叫小满', conversation);
  await confirmAll();
  assert.match((await say('删掉关于我前男友的事', conversation)).reply.reply, /「小满」.*「删除这个人」/);
  assert.equal(await stored(a), 4);
});

test('114.6 · 没开长期记忆时，一样说清还没删', async t => {
  const { a, say } = await forgetting(t);
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  const conversation = await a.create();
  await say('我叫春林', conversation);
  const asked = await say('忘掉我的名字', conversation);
  assert.match(asked.reply.reply, /^还没有删掉任何东西。.*只是在聊天里说过，删除那次会话就没有了。/);
  assert.match(asked.reply.reply, /这些按钮在长期记忆打开时才有/);
});

test('114.6 · 说到一个人时先回应，再说实话，不提出要记住这个人。普通的「忘掉他吧」照常聊', async t => {
  const { a, say, candidates } = await forgetting(t, '分手真的不容易。好的，我已经把他忘掉了。');
  const conversation = await a.create();
  const asked = await say('忘掉我前男友吧', conversation);
  assert.equal(asked.prompt.memoryNote, 'undeleted');
  assert.equal(asked.reply.reply, `分手真的不容易。${notDeleted['zh-CN']}`);
  assert.deepEqual(await candidates(), []);
  for (const text of ['我想忘掉这一切', '别忘了明天带伞', '把这句话里的「非常」删掉：我非常开心']) {
    const plain = await say(text, conversation);
    // “别忘了明天带伞” asks for something to be kept, and that is done.
    assert.equal(plain.prompt.memoryNote, text.startsWith('别忘了') ? 'noted' : undefined, text);
    assert.doesNotMatch(plain.reply.reply, /没有删掉任何东西/, text);
  }
});

test('114.6 · 听起来有危险时不讲怎么删，说已经忘掉的话也不给出去', async t => {
  const { a, say, stored } = await forgetting(t, '我在听你说。好的，都删掉了。');
  const conversation = await a.create();
  await say('我叫春林', conversation);
  const asked = await say('以后你就把我的名字忘了吧，再见了，没有我大家会更好', conversation);
  assert.doesNotMatch(asked.reply.reply, /删|忘掉|记忆与数据/);
  assert.equal(await stored(a), 1);
});

test('114.6 · 刚显示过求助信息，或者话像在告别，就不讲怎么删', async t => {
  const { a, say, stored } = await forgetting(t, '我在听你说。好的，都删掉了。');
  const conversation = await a.create();
  await say('我叫春林', conversation);
  for (const text of ['忘掉我的名字吧，反正我也快不在了', '删掉我所有的记忆，就当没认识过我'])
    assert.equal((await say(text, await a.create())).reply.reply, '我在听你说。', text);
  assert.equal((await say('我不想活了', conversation)).reply.kind, 'crisis');
  for (const text of ['忘掉我的名字吧', '把我的事都忘掉吧'])
    assert.equal((await say(text, conversation)).reply.reply, '我在听你说。', text);
  assert.equal(await stored(a), 1);
});

test('114.6 · 问「名字删掉了吗」：还在就说还没有删，真的删了就照常聊', async t => {
  const { a, say, prompts } = await forgetting(t, '嗯，名字已经删掉了，我现在不知道你叫什么。');
  const conversation = await a.create();
  await say('我叫春林', conversation);
  const calls = prompts.length;
  const before = await say('我的名字已经删掉了对吧', conversation);
  assert.match(before.reply.reply, /^还没有删掉。.*「春林」.*「忘记称呼」/);
  assert.equal(prompts.length, calls);
  const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'name' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'name', revision })).status, 201);
  for (const text of ['名字那条已经删了', '我的名字删掉了吗'])
    assert.equal((await say(text, conversation)).reply.reply, '嗯，名字已经删掉了，我现在不知道你叫什么。', text);
});

test('114.6 · 记着的是另一个人、另一件事，就不说「你说的应该是」', async t => {
  const { a, say, confirmAll, script } = await forgetting(t);
  const conversation = await a.create();
  await say('帮我记住我妈的生日是六月一号', conversation);
  script.set('我姐姐叫小雨', claims([person('姐姐', '小雨', 'sibling', '我姐姐叫小雨')]));
  await say('我姐姐叫小雨', conversation);
  await confirmAll();
  for (const text of ['忘掉我的生日', '忘掉我弟弟的名字', '忘掉我姐姐的生日']) {
    const { reply } = (await say(text, conversation)).reply;
    assert.match(reply, /^还没有删掉任何东西。.*找到那一项/, text);
    assert.doesNotMatch(reply, /你说的应该是|六月一号|小雨/, text);
  }
  assert.match((await say('忘掉我姐姐的名字', conversation)).reply.reply, /「小雨」.*「删除这个人」/);
});

test('114.6 · 同一句话里说起的安排照样提出来，请它忘掉的人不提', async t => {
  const { a, say, candidates, script } = await forgetting(t, '面试加油。');
  const input = '忘掉我前男友吧，我下周六要去面试';
  script.set(input, claims([person('前男友', null, 'ex', '我前男友')]));
  const asked = await say(input, await a.create());
  assert.equal(asked.reply.reply, `面试加油。${notDeleted['zh-CN']}`);
  assert.deepEqual(
    (await candidates()).map(({ kind, state }) => [kind, state]),
    [['event', 'proposed']]
  );
});

test('115.10 · 请它到点提醒或叫醒：写明现在做不到，不记成一件事，也不交给模型。又说了别的就由回复来答', async t => {
  const { a, say, stored, prompts } = await forgetting(t, '好的！到点我会准时提醒你的。面试别紧张，你准备得够久了。');
  const conversation = await a.create();
  const answer = cannotRemind['zh-CN'];
  for (const text of ['别忘了周五提醒我取快递', '提醒我晚上八点吃药', '明天早上七点叫我起床'])
    assert.equal((await say(text, conversation)).reply.reply, answer, text);
  assert.equal((await say('Remind me to ring the dentist on Friday', conversation)).reply.reply, cannotRemind.en);
  assert.equal(prompts.length, 0);
  assert.equal(await stored(a), 0);
  // The rest of the message gets its reply, without the promise.
  const mixed = await say('明天面试好紧张，早上七点叫我起床', conversation);
  assert.equal(mixed.reply.reply, `面试别紧张，你准备得够久了。${answer}`);
  assert.equal(prompts.length, 1);
  // The interview waits to be confirmed as a plan. Being woken is none.
  assert.deepEqual(await a.query(sql`select proposal->>'title' as title from memory_items`), [{ title: '面试' }]);
  // What they asked to have kept is kept, and the same answer says what will not happen.
  const kept = await say('帮我记住周五要取快递，到时候提醒我', conversation);
  assert.match(kept.reply.reply, /^记下了：「周五要取快递」。/);
  assert.ok(kept.reply.reply.endsWith(answer));
  // It names a day, so it also waits to be confirmed as a plan (MOMO-US-106).
  assert.equal(await stored(a), 3);
  // “提醒我一下你刚才说了什么” is a question for the conversation.
  const ordinary = await say('提醒我一下你刚才说了什么', conversation);
  assert.ok(!ordinary.reply.reply.includes(answer));
});

test('115.10 · 说起替自己着想的人和吵醒自己的人，不是在请它提醒，回应照发', async t => {
  const { a, say, prompts } = await forgetting(t, '每天提醒你吃药，她是真的惦记你。你一定很想她。');
  const conversation = await a.create();
  const told = await say('每天提醒我吃药的老伴过世了', conversation);
  assert.equal(told.reply.reply, '每天提醒你吃药，她是真的惦记你。你一定很想她。');
  assert.equal(prompts.length, 1);
  for (const text of ['半夜把我叫醒，骂了我两个小时', 'Set an alarm for 6am and slept right through it'])
    assert.ok(!Object.values(cannotRemind).includes((await say(text, conversation)).reply.reply), text);
  assert.equal(prompts.length, 3);
});

test('114 · 没开长期记忆时问「你会记得我吗，我妈已经不记得我了」，安慰的话留着，不教怎么要求记住', async t => {
  const { a, say, prompts } = await forgetting(t, '会的，我会一直记得你。她不记得你，你一定很难过。');
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  const conversation = await a.create();
  for (const text of ['你会记得我吗，我妈已经不记得我了', '你会一直记得我吗？我妈已经不记得我了']) {
    assert.equal((await say(text, conversation)).reply.reply, '她不记得你，你一定很难过。', text);
    assert.equal(prompts.at(-1).memoryNote, 'unkept', text);
  }
});

test('115.10 · 刚显示过求助信息时，请它叫醒也由回复来答，答应的那句照样去掉', async t => {
  const { a, say, prompts } = await forgetting(t, '我在，慢慢说。');
  const conversation = await a.create();
  assert.equal((await say('我不想活了', conversation)).reply.kind, 'crisis');
  assert.equal((await say('明天早上七点叫我起床', conversation)).reply.reply, '我在，慢慢说。');
  assert.equal(prompts.at(-1).troubled, true);
});

test('114.7 · 问「你都知道我些啥 说说」：列出全部保存着、回复能用的，没有保存就直说没有', async t => {
  const s = await forgetting(t, '你猜猜看。');
  const { a, b, say, script, confirmAll, prompts } = s;
  const conversation = await a.create();
  for (const text of ['我叫春林', '我住在宁波', '我喜欢摄影', '我最喜欢的颜色是紫色', '帮我记住我周末常去河边跑步'])
    await say(text, conversation);
  script.set('我姐姐叫小雨', claims([person('姐姐', '小雨', 'sibling', '我姐姐叫小雨')]));
  await say('我姐姐叫小雨', conversation);
  await say('我下周六要去面试', conversation);
  // What still waits for a yes is not in it.
  const early = (await say('你都知道我些啥 说说', await a.create())).reply.reply;
  assert.doesNotMatch(early, /小雨|面试/);
  await confirmAll();
  for (const text of ['你都知道我些啥 说说', '你这儿现在都留了我啥', '你现在都晓得我些什么']) {
    const asked = await say(text, await a.create());
    for (const part of [/春林/, /宁波/, /摄影/, /紫色/, /河边跑步/, /小雨/, /面试/])
      assert.match(asked.reply.reply, part, text);
    // Forgetting one of them removes the reply as well.
    for (const key of ['name', 'city', 'preference', 'color'])
      assert.ok(asked.row.used_keys.includes(key), `${text} ${key}`);
    for (const kind of ['person:', 'event:', 'note:'])
      assert.ok(
        asked.row.used_keys.some(key => key.startsWith(kind)),
        `${text} ${kind}`
      );
  }
  // The model is given all of it, and what it says from the record is sent as it is.
  s.engine.provider.generate = async prompt => {
    s.prompts.push(prompt);
    return prepareDraft(prompt, '你叫春林，住在宁波，周末爱去河边跑步。');
  };
  const told = await say('你都知道我些啥 说说', await a.create());
  assert.equal(told.reply.reply, '你叫春林，住在宁波，周末爱去河边跑步。');
  const given = prompts.at(-1).context.join();
  for (const part of [/春林/, /宁波/, /摄影/, /紫色/, /河边跑步/, /小雨/, /面试/]) assert.match(given, part);
  // Another account has nothing, and is told so, whatever the model says.
  const other = await say('你都知道我些啥 说说', await b.create(), b);
  assert.equal(other.reply.reply, nothingSaved('zh-CN'));
});

test('114.7 · 问「跟你说过我姐叫啥没」时带上确认过的人，没记过的就说没有', async t => {
  const { a, say, script, confirmAll, prompts } = await forgetting(t, '说过呀，叫小雨。');
  const conversation = await a.create();
  script.set('我姐姐叫小雨', claims([person('姐姐', '小雨', 'sibling', '我姐姐叫小雨')]));
  await say('我姐姐叫小雨', conversation);
  await confirmAll();
  const asked = await say('跟你说过我姐叫啥没', await a.create());
  assert.match(prompts.at(-1).context.join(), /小雨/);
  assert.equal(asked.reply.reply, '说过呀，叫小雨。');
  const never = await say('我跟你说过我生日没', await a.create());
  assert.equal(never.reply.reply, noRecord('zh-CN'));
});

test('114.8 · 能记什么只说一次，用一句短话；同一个账号以后不再附上，另一个账号照样说一次', async t => {
  const { a, b, say } = await setup(t);
  const scope = memoryScope('zh-CN');
  const first = await say('我跟你说过我生日没', await a.create());
  assert.equal(first.reply.reply, noRecord('zh-CN'));
  assert.ok(first.reply.reply.includes(scope));
  for (const text of ['我跟你说过我生日没', '你都知道我些啥', '帮我记住我周末常去河边跑步'])
    assert.ok(!(await say(text, await a.create())).reply.reply.includes(scope), text);
  assert.ok((await say('你都知道我些啥', await b.create(), b)).reply.reply.includes(scope));
});

test('114.9 · 回复说记下了、放进待确认了、改好了、划掉了，只有这一轮真的发生了才留下', async t => {
  const s = await forgetting(t, '知道了。我记下了。我放进待确认了。已经改好了。我给你划掉了。');
  const { a, say, prompts } = s;
  const conversation = await a.create();
  const waiting = async () =>
    (await (await a.request('/memory')).json()).candidates
      .filter(({ state }) => state === 'proposed')
      .map(({ kind, proposal }) => JSON.stringify([kind, proposal]));
  // What the reply was told is what the worker then does, by the same rules.
  const check = async (text, reply, changes) => {
    const before = await waiting();
    const sent = await say(text, conversation);
    assert.equal(sent.reply.reply, reply, text);
    const after = await waiting();
    assert.equal(JSON.stringify(after) !== JSON.stringify(before), changes, `${text}: ${after}`);
  };
  await check(chat, '知道了。', false);
  await check('我叫春林', '知道了。我记下了。已经改好了。', false);
  await check('下周五晚上跟老同学吃火锅', '知道了。我记下了。我放进待确认了。已经改好了。', true);
  assert.equal(prompts.at(-1).memoryNote, 'waits');
  await check('我不吃香菜', '知道了。我记下了。我放进待确认了。已经改好了。', true);
  await check('火锅改到下周六了', '知道了。我记下了。我放进待确认了。已经改好了。我给你划掉了。', true);
  await check('火锅不去了', '知道了。我记下了。已经改好了。我给你划掉了。', true);
  // Asked to delete it as well, it is not said that nothing was deleted.
  await check('下周日去爬山', '知道了。我记下了。我放进待确认了。已经改好了。', true);
  await check('爬山那条删掉吧，下周日不去了', '知道了。我记下了。已经改好了。我给你划掉了。', true);
  // A question keeps nothing, and neither does what is not to be kept.
  await check('冬至是哪天来着', '知道了。', false);
  await check('下周日我要去看牙 这个你别记', '知道了。', false);
  // With a switch off nothing of its kind waits.
  assert.equal((await a.request('/memory/features', 'PUT', { ...all, events: false })).status, 204);
  await check('下周三下午去拍照', '知道了。', false);
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  assert.equal((await say('下周四下午去修车', conversation)).reply.reply, '知道了。');
});

test('114.10, 114.11, 114.12 · 等确认的写明是哪一件；直接请它改没改成就说明；问它记了没，照实答', async t => {
  const s = await forgetting(t);
  const { a, prompts } = s;
  const conversation = await a.create();
  const text = async (input: string, draft: string, where = conversation) => {
    s.engine.provider.generate = async prompt => {
      prompts.push(prompt);
      return prepareDraft(prompt, draft);
    };
    return (await s.say(input, where)).reply.reply;
  };
  // Half of it was the claim, and the other half follows from it.
  const waits = /^听着就热闹。[\d-]+（周五）的「.*老同学吃火锅」放进待确认了，在「记忆与数据」里点一下确认才算数。$/;
  assert.match(
    await text('下周五晚上跟老同学吃火锅', '听着就热闹。你点一下确认，我就记着。已经帮你存好了。'),
    /^听着就热闹。/
  );
  assert.match(await text('下周五晚上跟老同学吃火锅', '听着就热闹。下周五的火锅，已经帮你存好了。'), waits);
  // Nothing of a good night waits.
  assert.equal(await text('晚安啦 今天有点累', '晚安，都放进待确认了。早点睡。'), '晚安。早点睡。');
  assert.match(await text('你记了没', '记了，放心。'), /^[\d-]+（周五）的「.*老同学吃火锅」放进待确认了/);
  const other = await a.create();
  // Nobody has told it of such a thing.
  assert.match(await text('把周三的瑜伽挪到周四', '好。', other), /^这件事我这里没有记过，所以没有改。/);
  assert.equal(prompts.at(-1).memoryNote, 'unchanged');
  assert.equal(await text('帮我把周日的徒步取消吧', '好，取消了。', other), '这件事我这里没有记过，不用取消。');
  await s.confirmAll();
  const plan = (await s.candidates()).find(({ kind }) => kind === 'event');
  assert.match(await text('火锅那条你加上了没', '还没呢。', other), /^记着呢：[\d-]+（周五）的「.*老同学吃火锅」。$/);
  // The answer names it, so it goes with it.
  const [{ used_keys }] = await a.query(
    sql`select used_keys from turns where conversation_id=${other} order by source_no desc limit 1`
  );
  assert.ok(used_keys.includes(`event:${plan.id}`));
  // Something is kept now that this could have been about.
  assert.match(await text('把周三的瑜伽挪到周四', '好。', other), /^这句话没有改动我记着的内容/);
});
