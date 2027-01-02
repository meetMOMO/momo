import type { RelationType } from '@meetmomo/momo-contract';

// What people call those around them. The longer word comes first: 姐夫 is not 姐.
const words: readonly (readonly [RelationType, string])[] = [
  [
    'relative',
    '表[哥姐弟妹]|堂[哥姐弟妹]|侄[子女]|外甥女?|嫂子|姐夫|妹夫|弟媳|姑姑|姑妈|[大小]姨|姨妈|舅舅|[大小]舅|舅妈|叔叔|伯伯|大伯'
  ],
  ['grandparent', '爷爷|奶奶|外公|外婆|姥姥|姥爷'],
  ['child', '闺女|女儿|儿子|孩子|娃娃?|宝宝|(?<=[我俺])儿(?=叫|是|的名字)'],
  ['partner', '老公|老婆|媳妇儿?|老伴儿?|爱人|对象|男朋友|女朋友|男友|女友|太太|未婚[夫妻]'],
  ['sibling', '[大二三小亲]?(?:姐姐?|妹妹?|哥哥?(?!们)|弟弟?)'],
  ['friend', '闺蜜|发小|死党|哥们儿?|好朋友|好友|朋友|兄弟'],
  ['colleague', '同事'],
  ['roommate', '室友|舍友'],
  ['classmate', '(?:大学|高中|初中|小学|老)?同学|同桌|研友|师[兄弟姐妹]|学[长姐弟妹]'],
  ['teacher', '班主任|导师|教练|老师'],
  ['manager', '领导|老板|主管|组长|经理|护士长|店长|站长|主任|总监|上司'],
  ['neighbor', '邻居'],
  ['report', '徒弟|实习生|下属']
];
export const relationWords = words.map(([, pattern]) => pattern).join('|');
const readers = words.map(([relation, pattern]) => [relation, new RegExp(`^(?:${pattern})$`)] as const);
export const relationOf = (word: string): RelationType | undefined =>
  /^儿$/.test(word) ? 'child' : readers.find(([, pattern]) => pattern.test(word))?.[0];
