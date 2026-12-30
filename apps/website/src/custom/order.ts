// What somebody puts together on the page for custom orders. It stays in the browser: nobody receives orders yet.
export const subjects = [
  { id: 'cat', name: '猫', hint: '例如：豆包' },
  { id: 'dog', name: '狗', hint: '例如：馒头' },
  { id: 'person', name: '人物', hint: '例如：外婆' },
  { id: 'other', name: '别的角色', hint: '例如：小火箭' }
] as const;
export const editions = [
  { id: 'figure', name: '静态摆件', about: '只负责坐着，不用充电', picture: 'friends/momo' },
  { id: 'voice', name: 'AI 语音', about: '能对话，脸是立体的', picture: 'custom/voice' },
  { id: 'live', name: 'AI + 表情', about: '能对话，屏幕上有表情', picture: 'products/round-hello' },
  { id: 'motion', name: 'AI + 动作', about: '能对话，有表情，会转头', picture: 'custom/motion' }
] as const;
export const screens = [
  { id: 'round', name: '圆屏 1.75″', picture: 'products/round-hello' },
  { id: 'wide', name: '方屏 2.06″', picture: 'products/wide-hello' },
  { id: 'watch', name: '我的 Apple Watch', picture: 'shells/nori-hero' }
] as const;
export const natures = [
  { id: 'soft', name: '温柔', about: '先问你累不累', sample: '回来啦。先坐会儿，今天的事慢慢说。' },
  { id: 'playful', name: '俏皮', about: '先损你一句', sample: '你迟到了四分钟。我数着呢，也没有很想你。' },
  { id: 'curious', name: '好奇', about: '先问你去哪儿了', sample: '你身上有别的地方的味道。去哪儿了？讲讲。' }
] as const;

export type Order = {
  subject: (typeof subjects)[number]['id'];
  name: string;
  edition: (typeof editions)[number]['id'];
  screen: (typeof screens)[number]['id'];
  nature: (typeof natures)[number]['id'];
  callMe: string;
  notes: string;
};
export const emptyOrder: Order = {
  subject: 'cat',
  name: '',
  edition: 'live',
  screen: 'round',
  nature: 'playful',
  callMe: '',
  notes: ''
};
export const hasScreen = ({ edition }: Order) => edition === 'live' || edition === 'motion';
export const talks = ({ edition }: Order) => edition !== 'figure';

export const named = <T extends { id: string }>(list: readonly T[], id: string) => list.find(item => item.id === id)!;
export function shownAs(order: Order) {
  const { edition, screen } = order;
  return edition === 'live' ? named(screens, screen).picture : named(editions, edition).picture;
}
// Its first words, with the name it calls you by.
export function firstWords({ nature, callMe }: Order) {
  const { sample } = named(natures, nature);
  return callMe ? `${callMe}，${sample}` : sample;
}
// Only what applies to the chosen edition.
export function summary(order: Order, photos: { front?: string; back?: string }): [string, string][] {
  return [
    ['形象', `${named(subjects, order.subject).name}${order.name ? `，叫${order.name}` : ''}`],
    ['照片', `正面${photos.front ? '已选' : '还没选'}，背面${photos.back ? '已选' : '还没选'}`],
    ['版本', named(editions, order.edition).name],
    ...(hasScreen(order) ? [['屏幕', named(screens, order.screen).name] as [string, string]] : []),
    ...(talks(order)
      ? ([
          ['性格', named(natures, order.nature).name],
          ['怎么叫你', order.callMe || '还没填']
        ] as [string, string][])
      : []),
    ...(order.notes ? [['补充', order.notes] as [string, string]] : [])
  ];
}

const types = ['image/jpeg', 'image/png', 'image/webp'];
export function photoProblem({ type, size }: { type: string; size: number }) {
  if (!types.includes(type)) return '请选 JPG、PNG 或 WebP 图片。';
  if (size > 10 * 1024 * 1024) return '这张图片超过 10 MB，请换一张小一点的。';
}
