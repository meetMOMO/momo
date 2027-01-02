import { asWritten, simplified, type ReplyLanguage } from './language.js';

// Music by asking for it (MOMO-US-702). Fixed phrases decide what is an order, never the model, and the whole sentence
// has to be one: “我今天听了一首歌” is something to talk about. What was done is said in written words, so Momo never claims
// to play something that nobody hears.
export type Song = {
  id: string;
  title: string;
  // What people also call it, in any language.
  names?: string[];
  ms: number;
};
export type PlayerNow = 'none' | 'playing' | 'paused' | 'stopped';
export type MusicOrder =
  // `want`: what was asked for, in the user's own words. Without it any song will do. `all`: one after another.
  | { do: 'play'; want?: string; all?: true }
  | { do: 'next' | 'previous' | 'again' | 'pause' | 'resume' | 'stop' | 'current' | 'songs' };
export type MusicOutcome =
  // `instead`: this was asked for and is not there, so another one plays.
  | { kind: 'playing'; song: Song; instead?: string; all?: true }
  | { kind: 'resumed' | 'paused' | 'current'; song: Song; paused?: boolean }
  | { kind: 'songs'; songs: Song[] }
  // `unavailable`: this place cannot make a sound.
  | { kind: 'stopped' | 'nothing' | 'empty' | 'unavailable' };

const squeeze = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s,，、。．.!！?？~～:：;；“”"'‘’《》「」『』()（）\-—…]/gu, '');

const noun = '(?:音乐|歌曲?|曲子|曲)';
const verb = '(?:播放|放|播|来|听)';
const some = '(?:一?首|一?支|一?个|一?点儿?|一?些|一?下|几首)?';
const wish = '(?:我)?(?:现在)?(?:想要?|要)?';
const zh: [RegExp, MusicOrder['do']][] = [
  [
    new RegExp(
      `^(?:停止|关闭|关掉|关上|关了|关|停掉|停下|停|结束|退出)(?:一下)?(?:播放)?(?:这首)?(?:${noun}|播放)了?$`
    ),
    'stop'
  ],
  [new RegExp(`^${noun}(?:可以)?(?:停|关|停掉|关掉|关闭|停止)(?:了|掉|一下)*$`), 'stop'],
  [new RegExp(`^(?:别|不要|不用|不想)(?:再|继续)?(?:播放|放|播|听)(?:这首)?${noun}了?$`), 'stop'],
  [new RegExp(`^不听${noun}了$`), 'stop'],
  [new RegExp(`^暂停(?:一下)?(?:播放)?(?:这首)?(?:${noun}|播放)$`), 'pause'],
  [new RegExp(`^${noun}(?:先)?暂停(?:一下)?$`), 'pause'],
  [new RegExp(`^(?:继续|接着|恢复)(?:播放|放|播|听)(?:刚才的?|这首)?${noun}?$`), 'resume'],
  [new RegExp(`^(?:播放|放|播|听|切到?|换到?|跳到)?下一?(?:首|曲|支)${noun}?$`), 'next'],
  [new RegExp(`^(?:切歌|切一?首|换歌|换一?(?:首|个|支|下)${noun}?|换别的${noun}|跳过(?:这首)?${noun}?)$`), 'next'],
  [new RegExp(`^(?:播放|放|播|听|切到?|换到?|回到)?(?:上一?|前一?)(?:首|曲|支)${noun}?$`), 'previous'],
  [new RegExp(`^(?:重新|从头)(?:再)?(?:播放|放|播)(?:一遍|一次)?(?:这首)?${noun}?$`), 'again'],
  [new RegExp(`^(?:这首)?${noun}?再(?:播放|放|播|听)一(?:遍|次)(?:这首)?${noun}?$`), 'again'],
  [new RegExp(`^(?:现在|正在|刚才)?(?:在)?(?:播放|放|播)的?(?:是|叫)?(?:什么|哪首|啥)${noun}?(?:名字?)?$`), 'current'],
  [new RegExp(`^这(?:首|支|个)?${noun}(?:叫|是)(?:什么|啥)(?:${noun})?(?:名字?|名儿)?$`), 'current'],
  [new RegExp(`^(?:你)?(?:这里|这儿)?(?:现在)?(?:都)?(?:有|会放|能放|可以放)(?:什么|哪些|啥|哪几首)${noun}$`), 'songs'],
  [
    new RegExp(
      `^(?:有|看看|查看|打开)?(?:你的|我的)?(?:歌单|播放列表|曲库)(?:里)?(?:有什么|有哪些|都有什么)?${noun}?$`
    ),
    'songs'
  ]
];
// Only while something plays or waits. “停” or “继续” alone would otherwise mean the conversation.
const short: [RegExp, MusicOrder['do']][] = [
  [/^(?:停止|关掉|关了|关闭|关上|关|不听了|(?:别|不要|不用)再?(?:播放|放|播|唱)了)$/, 'stop'],
  [/^(?:先)?(?:暂停|停)(?:一下|一会儿?|下来|下)?$/, 'pause'],
  [/^(?:继续|接着放|接着来|恢复|播放)$/, 'resume'],
  [/^(?:换一个|下一个|换个|切换|切|跳过|换)$/, 'next'],
  [/^上一个$/, 'previous'],
  [/^(?:重来|再来一遍|再放一遍|从头开始)$/, 'again'],
  [/^(?:这|这首)(?:叫|是)(?:什么|啥)(?:名字?)?$/, 'current']
];
const en: [RegExp, MusicOrder['do']][] = [
  [/^(?:stop|turn off|end|quit) (?:the )?(?:music|song|playing|playback)$/, 'stop'],
  [/^pause (?:the )?(?:music|song|playback)$/, 'pause'],
  [/^(?:resume|continue|unpause) (?:the )?(?:music|song|playing|playback)$/, 'resume'],
  [/^(?:(?:play )?(?:the )?next (?:song|track|one)|skip (?:this )?(?:song|track))$/, 'next'],
  [/^(?:play )?(?:the )?(?:previous|last) (?:song|track)$/, 'previous'],
  [/^(?:play (?:it|this song) again|start (?:it|the song) over)$/, 'again'],
  [/^(?:what(?:'s|s| is) playing|what(?:'s|s| is) (?:this|the) song|what song is (?:this|it))$/, 'current'],
  [/^what (?:songs|music) do you have$/, 'songs']
];
const shortEn: [RegExp, MusicOrder['do']][] = [
  [/^stop(?: it)?$/, 'stop'],
  [/^pause$/, 'pause'],
  [/^(?:resume|continue|go on)$/, 'resume'],
  [/^(?:next|skip)(?: one)?$/, 'next'],
  [/^(?:previous|back)$/, 'previous']
];
const allZh = new RegExp(
  `^${wish}(?:(?:连续|顺序|循环|轮流|一直)${verb}(?:全部的?|所有的?)?${noun}?|${verb}(?:一下)?(?:全部|所有|整个|我的|这个)的?(?:歌单|播放列表|列表|${noun})|${verb}(?:歌单|播放列表|列表))$`
);
const allEn = /^play (?:all (?:the |my )?(?:songs|music)|(?:the|my) playlist|everything)$/;
const mood = '(?:好听|轻松|舒缓|安静|轻|喜欢|别的|其他)?';
const anyZh = new RegExp(
  `^(?:${wish}(?:随便|随机)?(?:播放|放|播|来)${some}(?:随便|随机|任意)?(?:一?首)?${mood}的?${noun}|我?(?:想要?|要)听${some}${mood}的?${noun}|听(?:一?首|一?点儿?|几首)${mood}的?${noun}|(?:随便|随机)(?:播放|放|播|来|听)(?:一?首|一?个|一?点儿?|一下)?|播放)$`
);
const anyEn =
  /^(?:play|put on)(?: me)?(?: (?:some|any|a|the))?(?: random| nice| relaxing)? (?:music|song|songs|tune)$|^play something$/;
// A named song needs a measure word or “…的歌” around it, unless it is one we have: “放假了” and “听我说” are no titles.
const namedZh = [
  new RegExp(`^${wish}(?:播放)(?:一?首|一?支|一下)?(?:${noun}(?!的))?(?<want>.{1,30})$`),
  new RegExp(`^${wish}${verb}(?:一?首|一?支|一?曲)(?<want>.{1,30})$`),
  new RegExp(`^${wish}${verb}(?:一?点儿?|一?些|一下|几首)?(?<want>.{1,30}的${noun})$`)
];
const exactZh = new RegExp(`^${wish}${verb}(?:一下|一?首|一?点儿?)?(?<want>.{1,30})$`);
const namedEn = /^(?:play|put on) (?:the song )?(?<want>.{1,60})$/;
// Talk about playing, not an order to play.
const talk = /怎么|为什么|为啥|不了|失败|多少|^(?:量|器|次数|率|权|页面|按钮)|吗$|呢$|(?:了|过)$/;

const fillers =
  /^(?:(?:嘿|嗨|喂|你好|hey|hi)?momo)?(?:请|麻烦)?你?(?:能不能|能|可以|可不可以)?(?:请)?(?:帮我|给我|替我|为我|帮忙)?(?:把)?/u;
const polite = /(?:给我听听?|听听|吧|啦|呗|啊|呀|嘛|好吗|好不好|可以吗|行吗|谢谢)$/u;
function plainWords(input: string) {
  const whole = simplified(squeeze(input));
  let text = whole.replace(fillers, '');
  // “可以放首歌吗” asks for it. “周杰伦的歌好听吗” does not.
  if (/^(?:momo)?你?(?:能|可以|可不可以)/.test(whole)) text = text.replace(/吗$/, '');
  for (let before = ''; before !== text;) [before, text] = [text, text.replace(polite, '')];
  return text;
}
const plainEnglish = (input: string) =>
  input
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[。.!！?？~～]+$/u, '')
    .replace(/^(?:(?:hey |hi )?momo,? )?(?:please |could you |can you )*/, '')
    .replace(/(?:,? please| for me)+$/, '');

// The song a request names. Its number counts from one, in the order the songs are listed.
const digits: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
export function findSong(want: string, songs: readonly Song[]): Song | undefined {
  const plain = simplified(squeeze(want)).replace(
    new RegExp(`^(?:这首|那首)|(?:这|那)?(?:一?首|支)?的?${noun}$`, 'gu'),
    ''
  );
  if (!plain) return;
  const number = /^第([一二两三四五六七八九十]|\d{1,3})(?:首|个|支)?$/.exec(plain)?.[1];
  if (number) return songs[(digits[number] ?? Number(number)) - 1];
  const called = ({ title, names = [] }: Song) => [title, ...names].map(name => simplified(squeeze(name)));
  return (
    songs.find(song => called(song).includes(plain)) ??
    // “晨光那首钢琴曲”. Only one song may fit, and a single character fits too much.
    (found => (found.length === 1 ? found[0] : undefined))(
      songs.filter(song => called(song).some(name => name.length > 1 && plain.includes(name)))
    )
  );
}

export function musicOrder(input: string, now: PlayerNow, songs: readonly Song[]): MusicOrder | undefined {
  if (input.length > 60) return;
  const [chinese, english] = [plainWords(input), plainEnglish(input)];
  const matches = ([rule]: [RegExp, unknown]) => rule.test(chinese) || rule.test(english);
  // The list comes first, so that “播放全部歌曲” is not taken for a title.
  if (allZh.test(chinese) || allEn.test(english)) return { do: 'play', all: true };
  const known = [...zh, ...en].find(matches);
  if (known) return { do: known[1] } as MusicOrder;
  if (now === 'playing' || now === 'paused') {
    const control = [...short, ...shortEn].find(matches);
    if (control) return { do: control[1] } as MusicOrder;
  }
  if (anyZh.test(chinese) || anyEn.test(english)) return { do: 'play' };
  const exact = exactZh.exec(chinese)?.groups?.want;
  // The reply says the name of a song the way it was asked for.
  const play = (want: string): MusicOrder => ({ do: 'play', want: asWritten(squeeze(input), want) });
  if (exact && findSong(exact, songs) && !talk.test(exact)) return play(exact);
  for (const rule of namedZh) {
    const want = rule.exec(chinese)?.groups?.want;
    if (want && !talk.test(want) && /[\p{L}\p{N}]/u.test(want)) return play(want);
  }
  const title = namedEn.exec(english)?.groups?.want;
  // “play” means a game or a joke just as often, so in English only what we have counts.
  if (title && findSong(title, songs)) return { do: 'play', want: title };
}

const list = (songs: readonly Song[], open: string, close: string, and: string) =>
  songs
    .slice(0, 8)
    .map(({ title }) => `${open}${title}${close}`)
    .join(and);
export function musicReply(language: ReplyLanguage, outcome: MusicOutcome): string {
  const chinese = language === 'zh-CN';
  switch (outcome.kind) {
    case 'playing': {
      const { song, instead, all } = outcome;
      if (instead)
        return chinese
          ? `“${instead}”我这里还没有，先放《${song.title}》。`
          : `I don’t have “${instead}” yet, so here is “${song.title}”.`;
      if (all)
        return chinese
          ? `好，一首接一首放，先放《${song.title}》。`
          : `One after another, starting with “${song.title}”.`;
      return chinese ? `好，放《${song.title}》。` : `Playing “${song.title}”.`;
    }
    case 'resumed':
      return chinese ? `好，接着放《${outcome.song.title}》。` : `Going on with “${outcome.song.title}”.`;
    case 'paused':
      return chinese ? '好，先停在这里。说“继续”就接着放。' : 'Paused. Say “continue” to go on.';
    case 'current':
      if (outcome.paused)
        return chinese ? `停在《${outcome.song.title}》，说“继续”就接着放。` : `“${outcome.song.title}”, paused.`;
      return chinese ? `现在放的是《${outcome.song.title}》。` : `This is “${outcome.song.title}”.`;
    case 'stopped':
      return chinese ? '好，音乐关掉了。' : 'The music is off.';
    case 'nothing':
      return chinese
        ? '现在没有在放音乐。想听就说“放首歌”。'
        : 'Nothing is playing. Say “play some music” if you like.';
    case 'songs': {
      const { songs } = outcome;
      return chinese
        ? `现在有 ${songs.length} 首：${list(songs, '《', '》', '、')}。想听哪首，就说“播放”加歌名。`
        : `There are ${songs.length} songs: ${list(songs, '“', '”', ', ')}. Say “play” and a name.`;
    }
    case 'empty':
      return chinese ? '这里还没有可以放的歌。' : 'There are no songs here yet.';
    case 'unavailable':
      return chinese
        ? '我在这里放不了音乐。可以打开网页版跟我说，或者在语音通话里说。'
        : 'I can’t play music here. Ask me on the web page or in a voice call.';
  }
}
// The music itself is the answer, or the silence. Anything else has to be heard on a device without a screen.
export const speaksForItself = (outcome: MusicOutcome) =>
  outcome.kind === 'playing' ? !outcome.instead : ['resumed', 'paused', 'stopped'].includes(outcome.kind);
