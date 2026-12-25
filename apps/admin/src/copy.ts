import { feedbackCopy, protectionWording, serviceNames } from '@meetmomo/momo-wording';
import type { Case, Status, Turn } from './types';

// The database stores codes. A code nobody has named yet is shown as it is, so nothing gets lost.
export const named = (names: Record<string, string>, code: string | null | undefined) =>
  code ? (names[code] ?? code) : '—';

const time = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});
export const when = (at: string | null | undefined) => (at ? time.format(new Date(at)) : '—');
export const count = (value: number) => value.toLocaleString('zh-CN');
export const ms = (value: number | null | undefined) =>
  value === null || value === undefined
    ? '—'
    : value < 1000
      ? `${Math.round(value)} 毫秒`
      : `${(value / 1000).toFixed(1)} 秒`;

const wording = protectionWording.table['zh-CN'].panel;
export const complaintKinds: Record<string, string> = wording.kindNames;
export const complaintCategories: Record<string, string> = wording.categories;
export const feedbackCategories: Record<string, string> = feedbackCopy['zh-CN'].categories;

export const roles = { duty: '值班员', admin: '管理员' };
export const dispositions: Record<string, string> = {
  handoff_confirmed: '已交接',
  reviewed_no_contact: '复核后不联系',
  false_positive: '误报'
};
const reviewNames: Record<string, string> = {
  self_harm: '自伤或自杀',
  violence: '暴力',
  sexual: '色情',
  privacy: '隐私',
  manipulation: '操控或诱导',
  identity: '身份不实',
  medical: '医疗建议',
  other: '其他'
};
export function caseReason(code: string) {
  if (code === 'input') return '用户的消息被判为危机';
  if (code.startsWith('review:')) return `回复在审核时被拦下：${named(reviewNames, code.slice(7))}`;
  return code;
}
export const noticeOutcomes: Record<string, string> = {
  started: '正在发送',
  accepted: '已送到值班群',
  refused: '对方拒收',
  timeout: '超时',
  error: '发送失败',
  deferred: '不在班次，等下一班',
  no_plan: '没有值班表'
};
export function caseState(item: Case) {
  if (item.closed) return `已结束 · ${named(dispositions, item.disposition)}`;
  if (item.claimed_by) return `${item.claimed_by} 已认领`;
  if (item.unattended) return '无人接手';
  return item.notified ? '已通知，等人认领' : '没有通知到';
}

export const alertNames: Record<string, string> = {
  failed: '有任务失败，不会自己重试',
  external: '外部清理没有完成',
  online: '有删除超过 24 小时还没做完',
  corrections: '有记忆更正卡住了',
  unknown: '有外部调用不知道结果，可能已经扣费',
  escalations: '有危机个案等人处理',
  backlog: '任务在堆积',
  screen_timeouts: '输入检查经常超时',
  screen_errors: '输入检查连不上、密钥失效，或内容被对方拦截',
  intent_faults: '意图识别经常出错',
  intent_latency: '意图识别太慢',
  turn_latency: '回复太慢'
};
export const jobNames: Record<string, string> = {
  memory: '提取记忆',
  online: '删除在线数据',
  external: '清理外部数据',
  backup: '清理备份',
  export: '导出数据',
  reflect: '整理记忆',
  observe: '记录'
};
export const jobStates: Record<string, string> = {
  queued: '排队中',
  processing: '进行中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消'
};
export const channels = { replies: '回复', speech: '朗读', text: '全部功能' };
// What went wrong, and so what has to be checked again before the channel may come back.
export const faults: Record<keyof typeof channels, Record<string, string>> = {
  replies: {
    unsafe_reply: '发出了不该发的回复',
    missed_crisis: '漏掉了危机',
    delivery: '回复发错、发重或丢失',
    cost: '费用异常'
  },
  text: {
    leak: '内容泄露',
    isolation: '看到了别人的内容',
    unsafe_reply: '发出了不该发的回复',
    missed_crisis: '漏掉了危机',
    delivery: '回复发错、发重或丢失',
    cost: '费用异常'
  },
  speech: {
    unsafe_reply: '读出了不该读的内容',
    isolation: '听到了别人的内容',
    delivery: '读错或读重',
    leak: '内容泄露',
    cost: '费用异常'
  }
};
export const stopping = {
  replies:
    '停用后不再生成回复、主动问候和新的记忆，也不让新用户注册。用户照常能登录、看以前的聊天、导出、删除和投诉，说到危机时照样给求助信息。发来的消息只收到暂停说明，直到管理员恢复。',
  text: '只在内容正在泄露时用。停用后，正在等的消息不再回复，没做完的记忆提取和数据导出也会取消。用户连登录、投诉和删除数据也用不了，直到管理员恢复。只想让 Momo 先别回复，请改用「停用回复」。',
  speech: '停用后没有朗读，打字和说话照常，直到管理员恢复。'
};
export const breaches = (alerts: Status['alerts']) => alerts.map(code => named(alertNames, code));

export const steps: Record<string, string> = {
  screen: '输入检查',
  queue: '排队',
  context: '准备上下文',
  recall: '换说法找记忆',
  intent: '意图',
  generation: '生成回复',
  review: '审核回复',
  delivery: '交付',
  speech: '朗读',
  transcription: '语音识别',
  memory: '记忆',
  greeting: '问候',
  reply: '生成回复',
  safety: '安全检查',
  extraction: '人物和习惯识别',
  speech_minimax: '朗读（MiniMax）',
  speech_aliyun: '朗读（百炼）'
};
export const outcomes: Record<string, string> = {
  started: '没有结果',
  success: '成功',
  failed: '失败',
  blocked: '内容被对方拦截',
  cancelled: '已取消',
  unknown: '结果不明'
};
export const turnStates: Record<string, string> = {
  queued: '排队中',
  processing: '正在回复',
  paused: '暂停',
  cancelled: '已取消',
  committed: '已回复'
};
export const turnKinds: Record<string, string> = {
  normal: '正常回复',
  crisis: '求助提示',
  safe: '安全提示',
  other: '关于他人的提示',
  fault: '故障提示',
  minor: '自述未成年的说明'
};
export const intents: Record<string, string> = {
  share: '分享',
  vent: '倾诉',
  advice: '求建议',
  recall: '回忆',
  plan: '求计划',
  correct: '更正',
  task: '办事',
  other: '其他'
};
export const intentSources: Record<string, string> = {
  rule: '规则判断',
  model: '模型判断',
  fallback: '模型没把握，按规则判断'
};
export const tones: Record<string, string> = { warm: '温暖', bright: '明快', gentle: '轻柔' };
export const memoryKinds: Record<string, string> = {
  fact: '事实',
  event: '事件',
  habit: '习惯',
  person: '身边的人',
  trait: '生活习惯',
  told: '说过的话',
  correction: '等确认的更正',
  note: '让它记住的事'
};
export const clients: Record<string, string> = {
  web: '网页',
  ios: '苹果手机',
  android: '安卓手机',
  device: '小智设备'
};
const screenLabels: Record<string, string> = {
  none: '没有危险',
  self: '本人有危险',
  other: '别人有危险',
  unclear: '说不清，按危机处理',
  'fault:timeout': '检查超时',
  'fault:error': '检查出错',
  'fault:indeterminate': '检查没有给出明确结果',
  'fault:budget': '检查额度用完',
  'fault:blocked': '内容被对方拦截'
};
export function screenText(turn: Extract<Turn, { removed: false }>) {
  if (!turn.screen) return turn.screen_version?.startsWith('off/') ? '没有打开，只看关键词' : '—';
  return `${named(screenLabels, turn.screen)}${turn.screen_keyword ? '，命中关键词' : ''}`;
}

export const actions: Record<string, string> = {
  login: '登录',
  login_failed: '登录失败',
  password: '改自己的口令',
  operator_add: '新建后台账号',
  operator_password: '重设后台账号的口令',
  operator_enable: '启用后台账号',
  operator_disable: '停用后台账号',
  switch: '改开关',
  restore: '从备份恢复',
  account_suspend: '停用账号',
  account_unsuspend: '启用账号',
  account_disable: '锁定账号',
  account_enable: '解除锁定',
  logins_end: '结束全部登录',
  password_reset: '重置口令',
  invitation_issue: '发邀请码',
  invitation_revoke: '作废邀请码',
  chat_view: '查看聊天',
  case_claim: '认领个案',
  contact_view: '查看联系方式',
  case_close: '结束个案',
  complaint_answer: '答复投诉',
  unknown_calls_seen: '把结果不明的调用标为已处理',
  job_replay: '重跑任务',
  channel_stop: '停用通道',
  channel_resume: '恢复通道'
};
const details: Record<string, string> = {
  account: '账号',
  role: '角色',
  from: '原来',
  to: '改为',
  logins: '登录数',
  uses: '可用次数',
  expires: '到期',
  decision: '结果',
  evidence: '凭证',
  source: '来源',
  operation: '任务',
  channel: '通道',
  faults: '故障项',
  build: '构建',
  replies: '回复'
};
const values: Record<string, string> = {
  ...roles,
  ...dispositions,
  ...jobNames,
  ...channels,
  ...faults.speech,
  ...faults.text,
  true: '开',
  false: '关',
  complaint: '投诉面板',
  notice: '安全提示',
  resumed: '恢复',
  stopped: '继续停止'
};
const bare = (text: string) => (text.startsWith('local:') ? text.slice(6) : text);
const value = (raw: unknown): string =>
  Array.isArray(raw) ? raw.map(value).join('、') : named(values, bare(String(raw)));
export const auditTarget = (target: string | null) =>
  target === null ? '—' : named({ debug: '调试开关', registration: '邀请注册' }, bare(target));
export const auditDetail = (detail: Record<string, unknown>) =>
  Object.entries(detail)
    .map(([key, raw]) => `${named(details, key)}：${key === 'expires' ? when(String(raw)) : value(raw)}`)
    .join('，');

const services: Record<string, string> = serviceNames['zh-CN'];
// The ledger writes a model as service/model/route.
export function modelText(version: string) {
  const [service = '', model, ...route] = version.split('/');
  const owner = services[service];
  if (!model || !owner) return version;
  return `${owner} · ${[model, ...route.filter(part => part !== 'primary')].join(' / ')}`;
}
