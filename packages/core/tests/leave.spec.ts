import { describe, expect, test } from 'vitest';
import { asksToStop, endsCall, leaveReply } from '../dist/index.js';

// MOMO-US-015. A miss goes to the model, which holds nobody back either. A false match ends a talk that was going on.
const stops = [
  '不聊了',
  '我不聊了，你忙吧',
  '不聊啦～',
  '我不想聊了',
  '不想再聊了',
  '不想跟你聊了',
  '别聊了',
  '今天不聊了',
  '好累啊，不想聊了',
  '困了，先不聊了',
  '我要去接孩子了，先不聊了',
  '我妈叫我了，先不聊了',
  '我还得去睡觉，先不聊了',
  '我还要写作业，不聊了',
  '没事了，不聊了',
  '我们不聊了好不好？',
  '好了，不聊了不聊了',
  '先聊到这儿吧',
  '那今天就先聊到这里，明天继续',
  '我们就聊到这吧，谢谢',
  '今天就到这里',
  '到此为止吧',
  '今天先这样吧',
  '先这样，我去吃饭了',
  '结束对话',
  '我想结束聊天',
  'Momo，退出',
  '停',
  '停下来',
  '挂断',
  '挂电话吧',
  '不聊了，下次再说',
  'Stop',
  'Let’s stop here.',
  'Can we stop here?',
  'I’m done chatting',
  "I don't want to talk anymore",
  'I want to end this chat',
  'end the chat',
  'hang up please',
  'That’s all for today, thanks',
  'OK, stop now'
];
// The end of a call, and an ordinary message in a chat.
const goodbyes = [
  '拜拜',
  '再见啦，明天见。',
  '晚安',
  '挂了啊',
  '我先挂了',
  '我先睡了',
  '不早了，我要睡了，明天聊',
  '下次再聊',
  '我得去开会了，回头聊',
  '我还得去开会，拜拜',
  'bye',
  'Good night Momo',
  'I have to go now',
  'OK, talk to you later'
];
const others = [
  '我不想聊工作了',
  '不聊这个了',
  '不聊工作了，聊点别的',
  '不聊天了，我们玩游戏吧',
  '他说不聊了',
  '他生气了，不聊了',
  '我跟他不聊了',
  '不聊了吗？',
  '你不聊了吗',
  '不聊了？',
  '为什么不聊了',
  '「不聊了」是什么意思',
  '就这样吧',
  '算了，就这样吧',
  '换个话题吧',
  '先这样写，然后呢',
  '昨天聊到这的时候你说什么',
  '今天考试结束了',
  '我想下线这个功能',
  '怎么结束对话',
  '退出登录怎么操作',
  '停电了',
  '停车好难',
  '我挂科了',
  '我不想说了',
  '我不想上班了',
  '我不想活了',
  '我走了以后你会想我吗',
  '她说晚安了',
  '别走',
  '好的',
  '谢谢',
  '',
  '。',
  'Let’s stop talking about work',
  'I don’t want to talk about work anymore',
  'I don’t want to go on',
  'I’m done',
  'stop worrying',
  'I want to finish it',
  'How do I stop here?',
  'he said bye'
];
describe('015 · 说「不聊了」就停下', () => {
  test.each(stops)('停：%s', text => {
    expect(asksToStop(text)).toBe(true);
    expect(endsCall(text)).toBe(true);
  });
  test.each(goodbyes)('通话里道别就挂断，文字里照常回答：%s', text => {
    expect(asksToStop(text)).toBe(false);
    expect(endsCall(text)).toBe(true);
  });
  test.each(others)('不停：%s', text => expect(endsCall(text)).toBe(false));
  test('告别不提问、不挽留，求助过的人还会看到能找谁', () => {
    for (const language of ['zh-CN', 'en'] as const) {
      const plain = leaveReply(language);
      expect(plain).not.toMatch(/[?？]|别走|再聊|陪|想你|等你|舍不得|stay|miss|wait|leave me|come back/i);
      const helped = leaveReply(language, { region: 'CN', line: { region: 'CN', phone: '010-1234' } });
      expect(helped.startsWith(plain)).toBe(true);
      expect(helped).toContain('010-1234');
    }
  });
  test('很长的话也很快有结果', () => {
    // 读法不止一种的重复会让时间翻倍地涨，一条「嗯嗯嗯……」就能拖住整个服务。
    const pieces =
      '嗯 哦 噢 拜 好 好了 好的 行 谢谢 就好 我先 先 不聊了 不聊了就好 就聊到这 今天先就聊到这 有点困 要去睡 8'
        .split(' ')
        .concat('ok ', 'thanks ', 'bye ', 'so well ', 'stop now ', 'i think ');
    for (const piece of pieces)
      for (const end of ['', '他', 'x']) {
        const text = piece.repeat(80).slice(0, 79) + end;
        const from = performance.now();
        endsCall(text);
        expect(performance.now() - from, text).toBeLessThan(100);
      }
  });
});
