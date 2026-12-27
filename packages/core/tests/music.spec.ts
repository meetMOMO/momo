import { expect, test } from 'vitest';
import { findSong, musicOrder, musicReply, speaksForItself, type PlayerNow, type Song } from '../dist/index.js';

// MOMO-US-702: which sentences are an order to play, and which are talk.
const songs: Song[] = [
  { id: 'morning', title: '晨光', names: ['Morning Light'], ms: 40_000 },
  { id: 'rain', title: '小雨', names: ['Light Rain'], ms: 40_000 },
  { id: 'stars', title: '星空', names: ['Starry Sky', '星星'], ms: 40_000 }
];
const order = (text: string, now: PlayerNow = 'none') => musicOrder(text, now, songs);

test.each([
  '播放音乐',
  '放首歌',
  '放一首歌吧',
  '来点音乐',
  'Momo，放点音乐',
  '帮我随便放一首歌',
  '随机播放',
  '我想听歌',
  '我想听音乐',
  '播放一首好听的歌',
  '可以放首歌吗',
  '播放',
  'play some music',
  'Please play a song'
])('随便放一首：%s', text => expect(order(text)).toEqual({ do: 'play' }));

test.each([
  ['播放晨光', '晨光'],
  ['放《小雨》', '小雨'],
  ['我想听星空', '星空'],
  ['来一首晨光。', '晨光'],
  ['播放星星这首歌', '星空'],
  ['放第二首', '小雨'],
  ['播放第 3 首歌', '星空'],
  ['play Morning Light', '晨光'],
  ['put on light rain please', '小雨']
])('点一首有的：%s', (text, title) => {
  const asked = order(text);
  expect(asked).toMatchObject({ do: 'play' });
  expect(findSong((asked as { want: string }).want, songs)?.title).toBe(title);
});

test.each([
  ['播放一首周杰伦的音乐', '周杰伦的音乐'],
  ['放一首稻香', '稻香'],
  ['我想听周杰伦的歌', '周杰伦的歌'],
  ['播放七里香', '七里香']
])('点一首没有的：%s', (text, want) => {
  expect(order(text)).toEqual({ do: 'play', want });
  expect(findSong(want, songs)).toBeUndefined();
});

test.each(['播放所有歌曲', '连续播放', '播放我的歌单', '播放播放列表', '循环播放音乐', 'play all songs'])(
  '一首接一首：%s',
  text => expect(order(text)).toEqual({ do: 'play', all: true })
);

test.each([
  ['下一首', 'next'],
  ['切歌', 'next'],
  ['换一首歌', 'next'],
  ['播放下一首', 'next'],
  ['next song', 'next'],
  ['上一首', 'previous'],
  ['暂停播放', 'pause'],
  ['暂停音乐', 'pause'],
  ['继续播放', 'resume'],
  ['关闭音乐', 'stop'],
  ['把音乐关掉', 'stop'],
  ['关掉音乐', 'stop'],
  ['停止播放', 'stop'],
  ['音乐停一下', 'stop'],
  ['别放歌了', 'stop'],
  ['不听歌了', 'stop'],
  ['stop the music', 'stop'],
  ['重新播放', 'again'],
  ['再放一遍这首歌', 'again'],
  ['现在放的是什么歌', 'current'],
  ['这首歌叫什么名字', 'current'],
  ['有什么歌', 'songs'],
  ['你有哪些歌', 'songs']
])('没在放也认得：%s', (text, done) => expect(order(text)).toEqual({ do: done }));

test.each([
  ['停', 'pause'],
  ['暂停', 'pause'],
  ['停一下', 'pause'],
  ['继续', 'resume'],
  ['关掉', 'stop'],
  ['别放了', 'stop'],
  ['下一个', 'next'],
  ['pause', 'pause'],
  ['stop', 'stop']
])('只有在放歌时才算：%s', (text, done) => {
  expect(order(text)).toBeUndefined();
  expect(order(text, 'stopped')).toBeUndefined();
  for (const now of ['playing', 'paused'] as const) expect(order(text, now)).toEqual({ do: done });
});

test.each([
  '我今天听了一首歌',
  '听歌',
  '在听音乐',
  '放假了',
  '放弃吧',
  '放心',
  '放松一下',
  '听我说',
  '来一下',
  '我想要一个拥抱',
  '播放量怎么这么低',
  '播放音乐怎么弄',
  '播放器坏了',
  '这首歌我听过',
  '他说想听周杰伦的歌',
  '周杰伦的歌好听吗',
  '我最近压力好大，想听听你的意见',
  '停下来想一想吧',
  '我不想活了',
  'play a game with me',
  'I played some music today'
])('是在聊天：%s', text => {
  for (const now of ['none', 'playing', 'paused', 'stopped'] as const) expect(order(text, now)).toBeUndefined();
});

test('回答说的是真的做了什么', () => {
  const [song] = songs;
  expect(musicReply('zh-CN', { kind: 'playing', song: song! })).toBe('好，放《晨光》。');
  const instead = { kind: 'playing', song: song!, instead: '周杰伦的歌' } as const;
  expect(musicReply('zh-CN', instead)).toBe('“周杰伦的歌”我这里还没有，先放《晨光》。');
  expect(musicReply('en', { kind: 'songs', songs })).toContain('“小雨”');
  // Without a screen nobody would know why another song plays.
  expect(speaksForItself(instead)).toBe(false);
  expect(speaksForItself({ kind: 'playing', song: song! })).toBe(true);
  expect(speaksForItself({ kind: 'nothing' })).toBe(false);
});
