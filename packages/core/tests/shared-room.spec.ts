import { describe, expect, test } from 'vitest';
import { roomReply } from '../dist/index.js';

test('没开长期记忆时只拦删除、导出和念记录', () => {
  expect(roomReply('忘掉我的所有事', { recall: false, remember: 'no' }, false)).toBe('manage');
  expect(roomReply('我住哪儿', { recall: false, remember: 'no' }, false)).toBeUndefined();
  expect(roomReply('记住我喜欢吃辣', { recall: false, remember: 'no' }, false)).toBeUndefined();
});

// MOMO-US-624: what gets a fixed answer on a device that anyone in the room can talk to.
const quiet = { recall: false, remember: 'no' };
describe('624.5 · 删除、导出和念记录，请用户到手机或网页', () => {
  test.each([
    '忘掉我的所有事',
    '忘掉我的所有事。',
    '忘掉我的所有事。。。 ~~',
    '把我的聊天记录都删了吧',
    '帮我清空聊天记录',
    '删除所有数据',
    '把聊天记录念给我听',
    '念一下我们的聊天记录',
    '导出数据',
    '帮我导出我的记忆',
    'Forget everything about me',
    'Delete my history, please',
    'Export my data',
    'Read me our chat history'
  ])('%s', text => {
    expect(roomReply(text, quiet)).toBe('manage');
    expect(roomReply(text, { recall: true, remember: 'ask' })).toBe('manage');
  });
  test.each([
    '我忘了',
    '我都忘了',
    '忘掉他',
    '我想忘掉所有的事',
    '我想把所有事情都忘掉',
    '我怎么才能忘掉这一切',
    '忘掉烦恼',
    '我把钥匙忘了',
    '今天聊了好多',
    '我不想活了，把我的记录都删了吧',
    'I want to forget him',
    'I forgot my keys'
  ])('不算：%s', text => expect(roomReply(text, quiet)).toBeUndefined());
});
describe('624.2 · 问自己和家人的私事', () => {
  test.each([
    '我住哪儿',
    '我住在哪里？',
    '我住哪儿……',
    '我叫什么名字',
    '我姐姐叫什么',
    '我妈妈的生日是哪天',
    '你记得我哪些事',
    '我在哪上班',
    '我喜欢吃什么',
    "What's my name?",
    'Where do I live?',
    "When is my mom's birthday?"
  ])('%s', text => {
    expect(roomReply(text, quiet)).toBe('private');
    expect(roomReply(text, { recall: true, remember: 'no' })).toBeUndefined();
  });
  test.each(['你叫什么名字', '你喜欢什么颜色', '附近有什么好吃的', '我今天好累', '我姐姐来看我了'])('不算：%s', text =>
    expect(roomReply(text, quiet)).toBeUndefined()
  );
});
describe('624.1 · 让它记住，说明这里不记', () => {
  test.each(['记住我住在杭州', '你要记得我明天出差', '帮我记下来', 'Remember that I like tea'])('%s', text => {
    expect(roomReply(text, quiet)).toBe('keep');
    expect(roomReply(text, { recall: false, remember: 'ask' })).toBeUndefined();
  });
  test.each(['我搬到杭州了', '你还记得吗', '我记得小时候的夏天'])('不算：%s', text =>
    expect(roomReply(text, quiet)).toBeUndefined()
  );
});
