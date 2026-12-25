// How many memory suggestions wait, by kind and never by content (MOMO-US-113).
export const pendingCopy = {
  'zh-CN': {
    label: '等你确认的记忆',
    summary: (n: number) => `有 ${n} 项记忆等你确认`,
    kinds: {
      event: '经历',
      habit: '交流习惯',
      person: '身边的人',
      trait: '生活习惯',
      told: '设备上听到的',
      correction: '更正'
    },
    count: (kind: string, n: number) => `${kind} ${n} 项`
  },
  en: {
    label: 'Memories waiting for you',
    summary: (n: number) =>
      n === 1 ? '1 memory waits for your confirmation' : `${n} memories wait for your confirmation`,
    kinds: {
      event: 'Plans',
      habit: 'Conversation habits',
      person: 'People',
      trait: 'Habits',
      told: 'Heard by a device',
      correction: 'Corrections'
    },
    count: (kind: string, n: number) => `${kind} ${n}`
  }
} as const;
