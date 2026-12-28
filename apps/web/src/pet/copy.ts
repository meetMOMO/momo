import type { UiLanguage } from '../i18n';

// What the pet's own page says (MOMO-US-608). Everything else on it is the chat page's wording.
type Copy = {
  entry: string;
  // The cat is the button that opens and closes the conversation.
  cat: (name: string) => string;
  chatPage: string;
  close: string;
};
export const petCopy: Record<UiLanguage, Copy> = {
  'zh-CN': {
    entry: '桌面宠物',
    cat: name => `和 ${name} 说话`,
    chatPage: '打开聊天页',
    close: '收起'
  },
  en: {
    entry: 'Desktop pet',
    cat: name => `Talk to ${name}`,
    chatPage: 'Open the chat page',
    close: 'Close'
  }
};
