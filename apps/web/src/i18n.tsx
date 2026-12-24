import { useEffect, useState } from 'react';
import type { ExternalService } from '@meetmomo/momo-contract';
import { forBuild, type Wording } from './server-build';

export type UiLanguage = 'zh-CN' | 'en';
// Who an outside service is, wherever the page says what was or will be sent to it.
export const serviceNames: Record<UiLanguage, Record<ExternalService, string>> = {
  'zh-CN': { openai: 'OpenAI', aliyun: '阿里云百炼', minimax: 'MiniMax', external: '外部模型服务' },
  en: {
    openai: 'OpenAI',
    aliyun: 'Alibaba Cloud Model Studio',
    minimax: 'MiniMax',
    external: 'an external model service'
  }
};
// Chinese text leaves a space before a Latin name.
export const spaced = (name: string) => (/^[!-~]/.test(name) ? ` ${name}` : name);
const storageKey = 'momo.ui.language';
const eventName = 'momo-ui-language';

const table = {
  'zh-CN': {
    language: '界面语言',
    chinese: '简体中文',
    english: 'English',
    chat: '聊天',
    lightMode: '切换浅色模式',
    darkMode: '切换深色模式',
    connecting: '正在连接…',
    modelConnecting: '正在检查模型状态…',
    modelRetrying: '暂时无法确认模型状态，正在重试…',
    chatModel: '聊天模型',
    localModel: '本机 · {model}',
    localModelRunning: '{model} · 本机运行',
    modelMissing: '缺少模型，请运行 ollama pull {model}',
    modelOffline: '模型离线，请检查本机 Ollama 服务',
    openaiModel: 'OpenAI · {model}',
    openaiUnconfigured: 'OpenAI · 未配置',
    openaiMissing: '模型不可用，请检查模型配置',
    openaiOffline: 'OpenAI 服务离线，正在重试…',
    externalModel: '外部 · {model}',
    externalOffline: '外部模型服务离线，正在重试…',
    externalService: '外部模型服务',
    modelConflict: '消息未发送。请核对当前模型后重试。',
    loginTitle: '与 Momo 聊聊',
    localIntro: '账号和对话保存在本机。日期按浏览器时区计算。长期记忆默认关闭，可在「记忆与数据」中开启。',
    syntheticIntro: '这是 AI 对话测试环境。请使用合成数据，避免输入个人信息。',
    localAccount: '本机账号',
    testAccount: '测试账号',
    localPassword: '本机口令',
    testPassword: '测试口令',
    accountPlaceholder: '字母、数字、下划线或短横线',
    passwordPlaceholder: '至少 8 位，请妥善保存',
    createAccount: '创建本机账号',
    login: '登录',
    existingAccount: '已有账号，去登录',
    firstUse: '首次使用，创建本机账号',
    realModel: '使用已配置的模型聊天',
    loginFailed: '未能登录，请核对测试账号、口令和本地服务。',
    accountUsed: '这个本机账号已被使用，请登录或换一个名字。',
    invalidAccount: '请检查账号格式，口令至少 8 位，首尾空格不计入长度。',
    serviceUnavailable: '无法登录，请检查账号、口令和网络连接。',
    accountUnavailable: '账号服务暂不可用，请稍后重试。',
    voiceUnknown: '语音提交结果待确认。请核对会话记录，消息不会自动重发。',
    priorVoiceRejected: '先前的语音消息未能发送。请核对会话记录。',
    submitUnknown: '暂未确认提交结果。重发同一条消息会沿用原编号。',
    retryUnknown: '未能确认上次调用免费或仍可重试。请稍后核对，也可以停止这条消息。',
    stopFailed: '无法停止，请查看最新状态。',
    editAgent: '编辑智能体 {name}',
    simulated: 'AI 助手 · 模拟服务',
    recovering: '连接中断，正在恢复…',
    reading: '正在读取会话…',
    emptyTitle: '今天想聊点什么？',
    localEmpty: '我会参考这段对话的近期内容。首次加载模型可能需要几秒。',
    syntheticEmpty: '输入合成样本，测试跨窗口对话与恢复。',
    latest: '回到底部',
    newMessages: '查看新消息',
    copyReply: '复制回复',
    unsavedNotice: '这类信息不会被保存。以后需要时，请再告诉我一次。',
    copied: '已复制',
    copyFailed: '复制失败，请手动选择文本',
    stopReading: '停止朗读',
    readReply: '朗读回复',
    syntheticVoice: 'AI 合成声音',
    retryGenerate: '核对后重新生成（可能收费）',
    paused: '生成已暂停',
    processing: '正在生成与审核',
    paidPaused: '费用待核对，已暂停',
    handling: '正在处理',
    stop: '停止',
    message: '消息',
    send: '发送',
    sending: '正在发送…',
    sendHint: 'Enter 发送，Shift + Enter 换行',
    draft: '草稿',
    restoreDraft: '恢复草稿',
    chatMenu: '会话与设置',
    shortConversation: '会话 {number}',
    localPlaceholder: '给 {name} 发消息…',
    syntheticPlaceholder: '输入合成消息…',
    newConversation: '新建会话',
    conversations: '会话列表',
    conversation: '会话 {number}',
    callActive: '通话中',
    agentSettings: '智能体设置',
    phraseGuide: '说法指南',
    memoryData: '记忆与数据',
    backToChat: '返回对话',
    removeConversation: '移除本会话',
    logout: '退出 {user}',
    createConversationFailed: '无法创建会话，请重新登录。',
    removeConfirm: '撤销本会话访问并移除消息？所有窗口都将无法再读取这段会话。',
    removeFailed: '会话移除失败，请重试。',
    logoutFailed: '退出失败，请检查连接。',
    welcome: '你好，我是 {name}',
    assistant: '我是 AI 助手，可能会说错。这里没有人工值守。',
    syntheticAssistant: '这是本地 AI 模拟环境，请勿输入真实个人信息。',
    startChat: '开始聊天'
  },
  en: {
    language: 'Interface language',
    chinese: '简体中文',
    english: 'English',
    chat: 'Chat',
    lightMode: 'Switch to light mode',
    darkMode: 'Switch to dark mode',
    connecting: 'Connecting…',
    modelConnecting: 'Checking model status…',
    modelRetrying: 'Model status unavailable. Retrying…',
    chatModel: 'Chat model',
    localModel: 'Local · {model}',
    localModelRunning: '{model} · local',
    modelMissing: 'Model missing. Run ollama pull {model}',
    modelOffline: 'Model offline. Check Ollama and the model',
    openaiModel: 'OpenAI · {model}',
    openaiUnconfigured: 'OpenAI · Not configured',
    openaiMissing: 'Model unavailable. Check the model configuration.',
    openaiOffline: 'OpenAI is offline. Retrying…',
    externalModel: 'External · {model}',
    externalOffline: 'The external model service is offline. Retrying…',
    externalService: 'an external model service',
    modelConflict: 'Message not sent. Check the current model and try again.',
    loginTitle: 'Chat with Momo',
    localIntro:
      'Accounts and conversations are stored on this device. Dates use your browser time zone. Long-term memory is off by default. Enable it under Memory & data.',
    syntheticIntro: 'This is an AI conversation test environment. Use synthetic data and avoid personal information.',
    localAccount: 'Local account',
    testAccount: 'Test account',
    localPassword: 'Local password',
    testPassword: 'Test password',
    accountPlaceholder: 'Letters, numbers, underscores or hyphens',
    passwordPlaceholder: 'At least 8 characters. Keep it safe.',
    createAccount: 'Create local account',
    login: 'Log in',
    existingAccount: 'I already have an account',
    firstUse: 'First time here? Create an account',
    realModel: 'Chat with the configured model',
    loginFailed: 'Could not log in. Check the test account, password and local service.',
    accountUsed: 'That local account is already in use. Log in or choose another name.',
    invalidAccount: 'Check the account format and use a password of at least 8 characters.',
    serviceUnavailable: 'Could not log in. Check your account, password and connection.',
    accountUnavailable: 'Account service unavailable. Try again later.',
    voiceUnknown: 'Voice delivery unconfirmed. Check your chat history. Messages will not be resent automatically.',
    priorVoiceRejected: 'An earlier voice message could not be sent. Check your chat history.',
    submitUnknown: 'The submission result is not confirmed. Resending uses the same message ID.',
    retryUnknown: 'The previous call could not be confirmed as free or retryable. Check again later or stop it.',
    stopFailed: 'Could not stop it. Check the latest status.',
    editAgent: 'Edit agent {name}',
    simulated: 'AI assistant · simulated service',
    recovering: 'Connection interrupted. Reconnecting…',
    reading: 'Loading conversation…',
    emptyTitle: 'What would you like to talk about today?',
    localEmpty: 'Recent turns in this conversation will be used. The first model response may take a few seconds.',
    syntheticEmpty: 'Enter a synthetic sample to test recovery across windows.',
    latest: 'Jump to latest',
    newMessages: 'View new messages',
    copyReply: 'Copy reply',
    unsavedNotice: 'This kind of information is not saved. If it matters later, please tell me again.',
    copied: 'Copied',
    copyFailed: 'Copy failed. Select the text manually.',
    stopReading: 'Stop reading',
    readReply: 'Read reply aloud',
    syntheticVoice: 'AI-generated voice',
    retryGenerate: 'Check and generate again (may be charged)',
    paused: 'Generation paused',
    processing: 'Generating and reviewing',
    paidPaused: 'Payment check pending',
    handling: 'Processing',
    stop: 'Stop',
    message: 'Message',
    send: 'Send',
    sending: 'Sending…',
    sendHint: 'Enter to send, Shift + Enter for a new line',
    draft: 'Draft',
    restoreDraft: 'Restore draft',
    chatMenu: 'Chat menu',
    shortConversation: 'Chat {number}',
    localPlaceholder: 'Message {name}…',
    syntheticPlaceholder: 'Enter a synthetic message…',
    newConversation: 'New conversation',
    conversations: 'Conversations',
    conversation: 'Conversation {number}',
    callActive: 'Call active',
    agentSettings: 'Agent settings',
    phraseGuide: 'Phrase guide',
    memoryData: 'Memory & data',
    backToChat: 'Back to chat',
    removeConversation: 'Remove conversation',
    logout: 'Log out {user}',
    createConversationFailed: 'Could not create a conversation. Log in again.',
    removeConfirm:
      'Revoke access to this conversation and remove its messages? No window will be able to read it afterward.',
    removeFailed: 'Could not remove the conversation. Try again.',
    logoutFailed: 'Could not log out. Check the connection.',
    welcome: 'Hello, I’m {name}',
    assistant: 'I’m an AI assistant and may be wrong. No human is monitoring this page.',
    syntheticAssistant: 'This is a local AI simulation. Do not enter real personal information.',
    startChat: 'Start chatting'
  }
} as const;
export const uiWording: Wording<typeof table> = {
  table,
  server: {
    'zh-CN': {
      modelConflict: '消息没发出去，请再发一次。',
      submitUnknown: '不确定刚才那条发出去没有。可以再点一次发送，不会发成两条。',
      removeConfirm: '删掉这个会话和里面的消息？删掉以后找不回来。',
      localIntro:
        '账号、对话和记忆都存在 Momo 的服务器上。回复是外部模型服务写的，你的消息、最近几轮对话和用得上的记忆会发给它。长期记忆一开始是关着的，登录后可以在「记忆与数据」里打开。日期按你浏览器的时区算。',
      // Whether anything is reviewed depends on the server's settings, which the page does not know.
      processing: '正在写回复',
      localAccount: '账号',
      localPassword: '口令',
      passwordPlaceholder: '输入你的口令'
    },
    en: {
      modelConflict: 'Your message was not sent. Please send it again.',
      submitUnknown: 'We’re not sure that message went out. You can press send again. It will not be sent twice.',
      removeConfirm: 'Delete this conversation and its messages? This cannot be undone.',
      localIntro:
        'Your account, conversations and memory are stored on Momo’s server. Replies are written by an external model service, which receives your messages, the last few turns and any memory that applies. Long-term memory starts off. You can turn it on under Memory & data after you log in. Dates use your browser’s time zone.',
      processing: 'Writing a reply',
      localAccount: 'Account',
      localPassword: 'Password',
      passwordPlaceholder: 'Your password'
    }
  }
};
const copy = forBuild(uiWording);
export type UiKey = keyof (typeof table)['zh-CN'];

function readLanguage(): UiLanguage {
  try {
    const value = window.localStorage.getItem(storageKey);
    if (value === 'en' || value === 'zh-CN') return value;
    return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}
export function useUiLanguage() {
  const [language, setLanguage] = useState<UiLanguage>(() =>
    typeof window === 'undefined' ? 'zh-CN' : readLanguage()
  );
  useEffect(() => {
    const update = () => setLanguage(readLanguage());
    window.addEventListener(eventName, update);
    return () => window.removeEventListener(eventName, update);
  }, []);
  return language;
}
export function setUiLanguage(language: UiLanguage) {
  try {
    window.localStorage.setItem(storageKey, language);
  } catch {
    /* private browsing */
  }
  window.dispatchEvent(new Event(eventName));
}
export function uiText(language: UiLanguage, key: UiKey, values: Record<string, string | number> = {}) {
  return copy[language][key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
}
export function LanguagePicker({ language }: { language: UiLanguage }) {
  return (
    <label className="language-picker">
      <span>{uiText(language, 'language')}</span>
      <select
        className="ui-select"
        value={language}
        onChange={event => setUiLanguage(event.target.value as UiLanguage)}
        aria-label={uiText(language, 'language')}
      >
        <option value="zh-CN">{uiText(language, 'chinese')}</option>
        <option value="en">{uiText(language, 'english')}</option>
      </select>
    </label>
  );
}
