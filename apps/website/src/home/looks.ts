// The outfits of the wardrobe. `screen`: centre and radius of the display in the 900 × 1072 picture, to lay another
// face over it. Two outfits of the old website are not here: they carry the emblem of a film hero.
export type Look = { id: string; name: string; quote: string; screen: [x: number, y: number, radius: number] };
const look = (id: string, name: string, quote: string, ...screen: Look['screen']): Look => ({
  id,
  name,
  quote,
  screen
});
export const looks = [
  look('savanna', '草原霸主', '草原归我。这张桌子也归我。', 450, 418, 148),
  look('bee', '小蜜蜂', '今天很忙，还有三个觉要睡。', 450, 425, 165),
  look('dino', '小恐龙', '刚才那声是吼，才没有喵。', 450, 462, 152),
  look('shark', '小鲨鱼', '谁带了金枪鱼三明治？', 450, 463, 152),
  look('lion', '醒狮', '锣鼓响了再叫我。', 450, 411, 151),
  look('fortune', '小财神', '祝你年年有鱼，罐罐有余。', 450, 413, 150),
  look('sailor', '小水手', '下一站，厨房。', 450, 412, 151),
  look('rain', '小雨衣', '雨衣穿好了，我在家等雨停。', 450, 413, 150),
  look('berry', '小草莓', '甜不甜，看我心情。', 450, 424, 164),
  look('timid', '胆小狮王', '谁、谁准这只老鼠进宫的？', 450, 419, 148),
  look('santa', '圣诞老人', '礼物归你，纸箱归我。', 450, 411, 151),
  look('deer', '小麋鹿', '谁给我的午觉装了铃铛？', 450, 412, 150),
  look('pumpkin', '小南瓜', '不给鱼干就捣蛋。', 450, 411, 150),
  look('witch', '小魔女', '再念一句咒语，今天就是周五。', 450, 413, 150),
  look('count', '吸血鬼伯爵', '送我的花？您真是太客气……', 450, 412, 151),
  look('garlic', '大蒜刺客', '三头大蒜，刚摘的。', 450, 412, 150),
  look('ghost', '小幽灵', '吓你一跳！……等等，什么声音？', 450, 414, 151),
  look('hunter', '捉鬼师', '抱歉，吸尘器忘关了。', 450, 413, 150),
  look('spider', '蜘蛛精', '别动，还差一只袖子。', 450, 412, 150),
  look('mummy', '木乃伊', '我只说想要条围巾。', 450, 412, 150)
];
export const faces = [
  { id: undefined, name: '原图' },
  { id: 'hello', name: '半眯微笑' },
  { id: 'hm', name: '嫌弃' },
  { id: 'wink', name: '侧眼偷笑' }
] as const;
