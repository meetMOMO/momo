import { spaced } from './ui.js';

// What Momo is called, how it talks and its voice (MOMO-US-017, 411, 611). The web page still keeps the same words in
// its own files, and a test compares them.
export const agentCopy = {
  'zh-CN': {
    description: '保存后，设定将用于当前账号的所有新回复。',
    name: '智能体名称',
    role: '角色介绍',
    rolePlaceholder: '留心日常、耐心倾听的 AI 伙伴',
    style: '说话风格',
    stylePlaceholder: '简短亲切，先倾听，按需给建议',
    invalidName: '名称请以文字或数字开头，可包含空格、点、短横线和下划线。',
    saving: '保存中…',
    save: '保存设置',
    saved: '设置已保存。',
    voice: '朗读音色',
    voiceHint: '音色保存后生效，语气随对话内容变化。',
    changeVoice: '更换朗读音色',
    voices: {
      title: '选择朗读音色',
      services: '供应商',
      search: '搜索音色',
      searchHint: '搜名字或特点，例如「温柔」',
      language: '语言',
      languages: { zh: '中文', yue: '粤语', en: '英语', other: '其他语言' },
      speaker: '声音',
      speakers: { all: '全部', woman: '女声', man: '男声', child: '童声' },
      current: '使用中',
      unavailable: '暂时读不到这家的音色。',
      empty: '没有符合的音色。',
      picked: (name: string, service: string) => `已选 ${name} · ${service}`,
      receiver: (service: string, host: string) =>
        `打开自动朗读后，新回复的文字会发给${spaced(service)}（${host}）合成声音，里面可能提到你说过的事。`,
      moved: (service: string, host: string) =>
        `自动朗读开着。换用后，新回复的文字改发给${spaced(service)}（${host}）合成声音，里面可能提到你说过的事。`,
      cancel: '取消',
      use: '使用这个音色',
      agree: '同意并使用',
      saving: '正在更换…'
    }
  },
  en: {
    description: 'Once saved, this profile applies to new replies in all chats on this account.',
    name: 'Agent name',
    role: 'Role description',
    rolePlaceholder: 'An AI companion who notices the little things and takes time to listen',
    style: 'Speaking style',
    stylePlaceholder: 'Warm and concise. Offer advice when helpful.',
    invalidName: 'The name must start with a letter or number and may include spaces, dots, hyphens and underscores.',
    saving: 'Saving…',
    save: 'Save settings',
    saved: 'Settings saved.',
    voice: 'Reading voice',
    voiceHint: 'Save to apply. Tone adapts to the conversation.',
    changeVoice: 'Change the reading voice',
    voices: {
      title: 'Choose a reading voice',
      services: 'Providers',
      search: 'Search voices',
      searchHint: 'Search by name or style',
      language: 'Language',
      languages: { zh: 'Chinese', yue: 'Cantonese', en: 'English', other: 'Other languages' },
      speaker: 'Speaker',
      speakers: { all: 'All', woman: 'Women', man: 'Men', child: 'Children' },
      current: 'In use',
      unavailable: 'These voices cannot be loaded right now.',
      empty: 'No matching voices.',
      picked: (name: string, service: string) => `Selected: ${name} · ${service}`,
      receiver: (service: string, host: string) =>
        `Once reading aloud is on, the text of new replies goes to ${service} (${host}) to be turned into speech. It may mention things you told Momo.`,
      moved: (service: string, host: string) =>
        `Reading aloud is on. With this voice, the text of new replies goes to ${service} (${host}) instead. It may mention things you told Momo.`,
      cancel: 'Cancel',
      use: 'Use this voice',
      agree: 'Agree and use',
      saving: 'Changing…'
    }
  }
} as const;
