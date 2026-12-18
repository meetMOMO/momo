// Fixed synthetic pairs for cross-conversation evaluation. Do not reuse the first-run result to tune rules.
const cities =
  '芜湖 台州 常州 漳州 泉州 盐城 合肥 桂林 嘉兴 温州 保定 洛阳 大连 宜昌 九江 珠海 绍兴 淮安 唐山 太原'.split(' ');
const aliases =
  '阿川 朵朵 竹青 明远 春林 舟舟 阿初 晓风 北辰 南乔 小陶 小满 桐桐 沐阳 木子 阿橙 石榴 洋洋 星河 若竹'.split(' ');
// A correction must stay within one fact key. Color + hobby pairs coexist.
const interests = '跑步 旅行 摄影 画画 游泳 爬山 喝茶 阅读 喝咖啡 看书 听音乐 猫 狗'.split(' ');
const colors = '绿色 紫色 橙色 红色 蓝色 粉色 黑色 白色 灰色 黄色'.split(' ');
const spans = [1, 3, 6, 9, 12, 18, 24, 36, 48, 72, 96, 120, 144, 168, 192, 240, 288, 360, 456, 696];
export const cases = spans.flatMap((hours, i) => {
  // Interests can be current together, so their change withdraws the previous one explicitly.
  const pair = (key, cue, values, before, after) => {
    const previous = values[i % values.length];
    const current = values[(i + (i < values.length ? 7 : 3)) % values.length];
    const change = (key === 'preference' ? `我不再喜欢${previous}了，` : '') + after + current;
    return { key, cue, previous, current, initial: before + previous, change };
  };
  const close = (key, activity, previous) => ({
    key,
    cue: activity,
    previous,
    current: null,
    initial: ['我正在', '我最近在', '我目前在', '我还在', '我现在正在'][i % 5] + activity,
    change: ['我结束', '我停止', '我不再', '我已经停止'][Math.floor(i / 5)] + activity + '了'
  });
  return [
    pair('city', '居住城市', cities, i % 2 ? '我最近住在' : '我目前居住在', i % 3 ? '我刚刚搬到' : '我现居'),
    pair('name', '称呼', aliases, i % 2 ? '我叫' : '叫我', i % 2 ? '请叫我' : '我叫'),
    i % 5 === 4
      ? pair('color', '颜色偏好', colors, '我最喜欢的颜色是', '我现在更喜欢')
      : pair('preference', '偏好', interests, i % 2 ? '我一直喜欢' : '我喜欢', i % 2 ? '我喜欢' : '我平时喜欢'),
    close('housing', '找房', '正在找房'),
    close('job', '找工作', '正在求职')
  ].map(row => ({ ...row, hours, id: `${row.key}-${String(i + 1).padStart(2, '0')}` }));
});
