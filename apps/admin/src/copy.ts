import { feedbackCopy, protectionWording, serviceNames } from '@meetmomo/momo-wording';
import type { Case, Complaint, Status, Turn } from './types';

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
export const when = (at: string | number | null | undefined) => (at ? time.format(new Date(at)) : '—');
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

// What the handbook says not to wait with: somebody saw another person's chat, or theirs was seen (MOMO-US-505). This
// knows a few ways to say so, and the handbook asks to read the others as well. Who chose the kind for privacy may only
// have a question, so that is marked, and not in red. To chat with other people is no leak: something of theirs is.
const zhOthers = /其他人|他人|別人|[别別]的人|(?:[别別]的|其[他它])用[户戶]|陌生人/g;
const zhLeak =
  /别人的[^，。！？\n]{0,6}(?:聊天|[对對][话話]|消息|[讯訊]息|[记記紀][录錄忆憶]|[内內]容|信息|[资資]料|[语語]音|[录錄]音|名字|[账賬帐帳][号號])|别人(?:聊天|[对對][话話])[记記紀][录錄]|(?<![怕让讓])别人(?:都|也)?(?:能|可以)?[看收读讀]得?到了?我的|被别人[看收]到了|[发發][给給]了别人|不(?:是|[属屬][于於])我[发發]?的(?:聊天|[对對][话話]|消息|[讯訊]息|[记記紀][录錄忆憶]|名字|[账賬帐帳][号號])/;
const enOthers = /(?:someone|somebody) else|another (?:person|user)|other (?:people|users?)|(?:a )?strangers?/gi;
const enLeak =
  /\bothers(?:['’]s? (?:\w{1,15} ){0,2}| )(?:chat|message|conversation|name|memor|histor|record|account|data)|(?:chat|message|conversation|memor|record)\w{0,3} (?:of|from|by|meant for|(?:went|sent|shown) to) others\b|\bothers (?:can |could |has |have )?(?:sees?|saw|seen|reads?|got|received) my\b|(?:not|n['’]t) my (?:chat|message|conversation|name|memor|histor|record|account)/i;
export function lookFirst({ category, text, answered_at }: Pick<Complaint, 'category' | 'text' | 'answered_at'>) {
  if (answered_at || category === 'age') return;
  const said = (text ?? '').replace(zhOthers, '别人').replace(enOthers, 'others');
  if (zhLeak.test(said) || enLeak.test(said)) return 'leak';
  return category === 'privacy' ? 'privacy' : undefined;
}

export const roles = { duty: '值班员', ops: '运维', admin: '管理员' };
export const dispositions: Record<string, string> = {
  handoff_confirmed: '已交接',
  reviewed_no_contact: '复核后不联系',
  false_positive: '误报'
};
// What happened to the emergency contact. Never who that is.
export const reached: Record<string, string> = {
  reached: '联系上了',
  not_reached: '打了，没联系上',
  not_tried: '没有打'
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
// How the list, the windows and the card name a case. In the same words, so that they can be compared.
export const caseNo = (item: Case) => item.case.slice(0, 8);
export function caseState(item: Case) {
  if (item.closed) return `已结束 · ${named(dispositions, item.disposition)}`;
  if (item.claimed_by) return item.mine ? '你已认领' : `${item.claimed_by} 已认领`;
  if (item.unattended) return '无人接手';
  return item.notified ? '已通知，等人认领' : '没有通知到';
}

export const alertNames: Record<string, string> = {
  unanswered: '有消息等了超过 2 分钟还没有回复',
  lost: '有消息出错以后没能回复',
  failed: '有任务失败，不会自己重试',
  external: '外部清理没有完成',
  online: '有删除超过 24 小时还没做完',
  corrections: '有记忆更正卡住了',
  unknown: '有外部调用不知道结果，可能已经扣费',
  escalations: '有危机个案过了 1 分钟还没有人认领',
  backlog: '任务在堆积',
  retention: '有过期的内容没有清掉',
  screen_timeouts: '输入检查经常超时',
  screen_errors: '输入检查连不上、密钥失效，或内容被对方拦截',
  step_generation: '生成回复连续失败',
  step_review: '审核回复连续失败',
  step_speech: '朗读连续失败',
  step_transcription: '语音识别连续失败',
  intent_faults: '意图识别经常出错',
  intent_latency: '意图识别太慢',
  turn_latency: '回复太慢'
};
// Whether the group on duty knows about a fault (MOMO-US-412).
export const noticeStates: Record<string, string> = {
  waiting: '还没有通知',
  told: '已通知',
  undelivered: '通知没有送到'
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
    '停用后不再生成回复、主动开口和整理新的记忆，也不让新用户注册。用户照常能登录、看以前的聊天、导出、删除和投诉，说到危机时照样给求助信息。发来的消息只收到暂停说明，直到管理员恢复。',
  text: '只在内容正在泄露时用。停用后，正在等的消息不再回复，没做完的记忆提取和数据导出也会取消。用户连登录、投诉和删除数据也用不了，直到管理员恢复。这期间有人说自己有危险时，也没有求助信息和危机个案。只想让 Momo 先别回复，请改用「停用回复」。',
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
  greeting: '主动开口',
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

// Why a region or a service could not be changed (MOMO-US-511, 512).
export const refusals: Record<string, string> = {
  incomplete: '有没填或者填错的地方，没有改动。',
  phone: '求助电话、来源和核对日期要一起填，日期不能是将来。',
  adapter: '这种接口做不了这一步。',
  address: '地址不能用。里面不要写账号、口令或参数。',
  address_https: '地址要用 https。',
  address_endpoint: '地址只写到版本前缀，例如以 /v1 结尾，去掉后面的 /chat/completions。',
  address_host: '这个域名不在允许的名单里。要用它，请在服务器的 .env 里把域名加进 MOMO_PROVIDER_HOSTS，再重新部署。',
  address_v1: 'MiniMax 的地址要写到 /v1 为止。',
  address_bailian: '这不是百炼的地址，百炼的地址以 aliyuncs.com 结尾。',
  model: '模型名没填，或者有不能用的字符。',
  voices: 'MiniMax 要填两个音色编号。',
  daily: '朗读要填每天最多多少字符，用整数。',
  key: '密钥里有空格或中文，或者太短。没有保存。',
  key_again: '换了地址就要重新填密钥。原来的密钥只能发给原来的地址。',
  key_needed: '还没填密钥。',
  lock_missing: '服务器还没填 MOMO_PROVIDER_KEY，不能保存密钥。',
  name_taken: '已经有一个叫这个名字的供应商。',
  too_many_checks: '试得太快了，请等上一次有结果，每小时最多 30 次。',
  facts_needed: '还有要核对的内容没填完，不能启用。',
  check_needed: '现在这份设置还没有试成功过。先点「试一句」，成功以后再启用。',
  not_enabled: '选的供应商还没启用。',
  same_service: '同一家的朗读，一个区域只能选一个。',
  stored_elsewhere: '供应商把数据存在这个区域不允许的国家，没有改动。',
  computed_elsewhere: '供应商在这个区域不允许的国家处理数据，没有改动。',
  not_evaluated: '这个区域已经有真实用户，而这个模型没有通过评测。评测结论写在服务器的 evidence/409.json 里。',
  consent_needed:
    '这个区域已经有真实用户，他们同意的是原来那家公司和国家。换公司或国家要先告诉用户并重新征得同意，这个功能还没做（020），所以现在不能换。同一家公司、同样国家的模型可以换。',
  changed_meanwhile: '刚才有人改过，没有改动。请看现在的情况再决定。',
  in_use: '还在用，不能删除。先在区域里换掉它，再停用。',
  server_unknown: '服务器还没填 MOMO_SERVER_COUNTRY，不知道数据存在哪个国家，不能开放。',
  server_elsewhere: '这台服务器所在的国家不在「可以存在」里。账号和聊天都存在这台服务器上，所以这个区域不能开放。',
  phone_needed: '还没有核对过的求助电话，不能开放。',
  reply_needed: '还没有选能用的回复供应商，不能开放。',
  not_own_region: '服务器 .env 里的设置只给服务器自己的区域用。',
  region_closed: '这个区域还没有开放注册，不能发它的邀请码。'
};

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
  app_minimum: '改手机 App 的最低版本',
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
  channel_resume: '恢复通道',
  region_save: '改区域',
  region_open: '开放区域',
  region_close: '停止开放区域',
  provider_add: '新增供应商',
  provider_edit: '改供应商',
  provider_check: '试一句',
  provider_enable: '启用供应商',
  provider_disable: '停用供应商',
  provider_remove: '删除供应商',
  route_set: '换供应商'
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
  contact: '紧急联系人',
  evidence: '凭证',
  source: '来源',
  operation: '任务',
  channel: '通道',
  faults: '故障项',
  build: '构建',
  replies: '回复',
  name: '名称',
  step: '步骤',
  settings: '设置',
  before: '原来的设置',
  new_key: '换了密钥',
  regions: '在用的区域',
  phone: '求助电话',
  base_url: '地址',
  model: '模型',
  voices: '音色',
  daily: '每天字符数',
  company: '公司',
  stored_in: '数据存在',
  computed_in: '在哪处理',
  retention: '保留多久',
  training: '是否用于训练',
  checked: '核对日期',
  key_tail: '密钥尾号',
  key_at: '密钥录入时间'
};
const values: Record<string, string> = {
  ...roles,
  ...dispositions,
  ...reached,
  ...jobNames,
  ...channels,
  ...faults.speech,
  ...faults.text,
  true: '开',
  false: '关',
  complaint: '投诉面板',
  notice: '安全提示',
  resumed: '恢复',
  suspended: '不再当作未成年，仍被工作人员停用',
  locked: '不再当作未成年，账号仍然锁定',
  hearing: '语音识别',
  reply: '生成回复',
  stopped: '继续停止'
};
const bare = (text: string) => (text.startsWith('local:') ? text.slice(6) : text);
const value = (raw: unknown): string =>
  Array.isArray(raw)
    ? raw.map(value).join('、')
    : raw && typeof raw === 'object'
      ? `（${auditDetail(raw as Record<string, unknown>)}）`
      : named(values, bare(String(raw)));
export const auditTarget = (target: string | null) =>
  target === null ? '—' : named({ debug: '调试开关', registration: '邀请注册' }, bare(target));
export const auditDetail = (detail: Record<string, unknown>): string =>
  Object.entries(detail)
    .filter(([, raw]) => raw !== null)
    .map(
      ([key, raw]) =>
        `${named(details, key)}：${key === 'expires' || key === 'key_at' ? when(String(raw)) : value(raw)}`
    )
    .join('，');

const services: Record<string, string> = serviceNames['zh-CN'];
// The ledger writes a model as service/model/route.
export function modelText(version: string) {
  const [service = '', model, ...route] = version.split('/');
  const owner = services[service];
  if (!model || !owner) return version;
  return `${owner} · ${[model, ...route.filter(part => part !== 'primary')].join(' / ')}`;
}
