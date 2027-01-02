import { z } from 'zod';
import {
  agentEdit,
  appleStatement,
  clientName,
  complaintRequest,
  deletionRequest,
  deletionScope,
  deviceBinding,
  deviceSettings,
  displayConnection,
  displayTicket,
  handoffRequest,
  loginRequest,
  manualPerson,
  memoryFeatures,
  messageRequest,
  newest,
  noteEdit,
  noticeAgreement,
  onboardingChoice,
  onboardingHint,
  personEdit,
  recoveryCodeRequest,
  recoveryRequest,
  refreshRequest,
  registerRequest,
  renameRequest,
  replyFeedbackRequest,
  uuid,
  voiceSample
} from './index.js';
import * as answers from './responses.js';

// The interface for phones (MOMO-US-602): what exists under /api/v1, what goes in, what comes out and how it fails. The
// server serves exactly this list, and the published document is generated from it. Once a phone app is out, this may
// only grow: the check in scripts/audit/openapi.ts refuses anything that would break an app already installed.
export const apiBase = '/api/v1';

// Every request names the app and its version: `X-Momo-App: ios/1.2.0`.
export const appHeader = 'X-Momo-App';
export const appPlatforms = ['ios', 'android'] as const;
export type AppPlatform = (typeof appPlatforms)[number];
export type AppVersion = { platform: AppPlatform; version: string };
const versionPattern = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
export const appVersion = z.string().regex(versionPattern);
export function parseApp(header: string | null | undefined): AppVersion | undefined {
  const [platform, version, ...rest] = (header ?? '').split('/');
  if (rest.length || !version || !versionPattern.test(version)) return;
  const known = appPlatforms.find(name => name === platform);
  return known && { platform: known, version };
}
export function older(version: string, minimum: string) {
  const parts = (text: string) => versionPattern.exec(text)!.slice(1).map(Number);
  const [a, b] = [parts(version), parts(minimum)];
  const i = a.findIndex((part, at) => part !== b[at]);
  return i >= 0 && a[i]! < b[i]!;
}

// `retry` says whether sending the very same request again can help. A message goes out again with the same
// client_message_id, so it is never kept twice.
export const apiErrors = {
  invalid_request: { status: 400, retry: false, meaning: '请求的内容不对，改了再发' },
  signed_out: {
    status: 401,
    retry: false,
    meaning: '访问令牌过期，或者这个登录已经停用。先用刷新令牌换一次，还是这样就请用户重新登录'
  },
  wrong_password: { status: 403, retry: false, meaning: '账号或口令不对' },
  weak_password: {
    status: 400,
    retry: false,
    meaning: '新口令太常见，或者和账号名太像，容易被人猜到。请用户换一个。已有的口令不受影响，照常登录'
  },
  registration_closed: { status: 403, retry: false, meaning: '现在不开放注册' },
  signup_needed: {
    status: 403,
    retry: false,
    meaning: '这个 Apple 账号还没有注册过。请用户看过说明并同意，再用 POST /register/apple 注册'
  },
  apple_refused: {
    status: 403,
    retry: false,
    meaning: 'Apple 给的凭证不对、过期或者用过了，也可能是账号停用了。请用户重新通过 Apple 登录一次'
  },
  handoff_refused: {
    status: 403,
    retry: false,
    meaning: '一次性的码不对、过期或者用过了，也可能是给它的那台手机已经退出登录。请在手机上重新要一个'
  },
  invitation_refused: { status: 403, retry: false, meaning: '邀请码不能用。不说明是哪里不对' },
  adults_only: { status: 403, retry: false, meaning: '没有满 18 周岁，不能注册' },
  notice_changed: {
    status: 403,
    retry: false,
    meaning: 'App 里的说明不是现在这一版。请用户更新 App，看过并同意新的说明'
  },
  new_password_needed: {
    status: 403,
    retry: false,
    meaning: '这是临时口令。请用户先在浏览器里打开网页版登录，设好新口令再回来'
  },
  notice_needed: {
    status: 403,
    retry: false,
    meaning: '说明更新过，用户还没有同意。先请用户看过并同意，再把同一条消息发一次'
  },
  not_found: { status: 404, retry: false, meaning: '没有这一项，可能已经删除，或者这台服务器没有这个功能' },
  name_taken: { status: 409, retry: false, meaning: '这个账号名已经用过' },
  changed: { status: 409, retry: false, meaning: '别处已经改过，或者现在的状态不允许。重新读取以后再决定' },
  removed: { status: 410, retry: false, meaning: '这条消息已经删除，不能用同一个编号再发' },
  too_long: { status: 413, retry: false, meaning: '内容超过长度上限。告诉用户缩短，不要截断后自己发' },
  invalid_audio: { status: 422, retry: false, meaning: '录音的格式不对，或者里面没有声音' },
  app_outdated: { status: 426, retry: false, meaning: '这个版本的 App 不再支持。显示去更新的页面，不要重试' },
  too_many: { status: 429, retry: true, meaning: '太频繁了，15 分钟后再试' },
  limit_reached: { status: 429, retry: false, meaning: '今天的次数或额度用完了，明天再来' },
  busy: { status: 503, retry: true, meaning: '服务器忙或者正在维护，过几秒用同样的内容再发一次' }
} as const satisfies Record<string, { status: number; retry: boolean; meaning: string }>;
export type ApiError = keyof typeof apiErrors;
export const apiError = z.object({
  // A code this app does not know yet is handled by `retry`.
  error: z.string().meta({ description: '固定的错误代码。以后会增加，遇到不认识的就看 retry' }),
  retry: z.boolean().meta({ description: '原样再发一次有没有用' })
});

export type Operation = {
  id: string;
  method: 'get' | 'post' | 'put' | 'delete';
  path: string;
  summary: string;
  // Without a login: logging in, the exchange of tokens and the receipt of a deletion.
  open?: true;
  body?: z.ZodType;
  query?: z.ZodObject;
  // `null` answers 204 without a body.
  answers: Partial<Record<200 | 201 | 202, z.ZodType | { type: string; description: string }>> | null;
  errors?: readonly ApiError[];
  // Where the chat's status alone does not say which of our codes it is.
  means?: Partial<Record<number, ApiError>>;
};

export const phoneLogin = loginRequest.extend({
  clientName: clientName.optional().meta({ description: '手机的名字，显示在「设备与登录」里' }),
  register: z.boolean().optional().meta({ description: '创建新账号。服务器上不开放' }),
  timezone: z
    .string()
    .min(1)
    .max(80)
    .optional()
    .meta({ description: 'IANA 时区，用来理解「明天」', examples: ['Asia/Shanghai'] })
});
// Signing up on the phone (MOMO-US-615). The three an invitation asks for go along when `anyone` is missing in the answer
// of GET /register, and stay away when it is there.
const phoneOnly = { clientName: phoneLogin.shape.clientName, timezone: phoneLogin.shape.timezone };
export const phoneRegister = registerRequest
  .partial({ invitation: true, birthDate: true, contact: true })
  .extend(phoneOnly);
export const appleLogin = appleStatement.extend(phoneOnly);
export const appleRegister = phoneRegister.omit({ user: true, password: true }).extend(appleStatement.shape);
// Another emergency contact (MOMO-US-404). The same checks and the same yes as at signup.
export const contactRequest = registerRequest.pick({ contact: true, agreed: true });
export const handoffLogin = handoffRequest.extend(phoneOnly);
export const switchRequest = z.strictObject({ enabled: z.boolean() });
export const speechSwitch = z.strictObject({
  enabled: z.boolean(),
  receiver: z.string().max(200).optional().meta({ description: '打开时带上 channels 里的 speechReceiver' })
});
export const greetingSwitch = z.strictObject({ enabled: z.boolean(), timezone: z.string().max(80).nullable() });
export const candidateDecision = z.strictObject({
  revision: z.number().int().nonnegative(),
  title: z.string().max(48).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
});
// POST /crashes (MOMO-US-614). Where in the program it happened and on what kind of phone. An error's message can quote
// what the user wrote, so there is no field for one, and every field only takes what a place in a program looks like.
export const crashReport = z.strictObject({
  app: z.string().regex(/^(?:ios|android)\/\d{1,4}(?:\.\d{1,4}){2}$/),
  at: z.iso.datetime(),
  system: z.string().regex(/^[\w .-]{1,40}$/),
  phone: z.string().regex(/^[\w ,.()-]{1,64}$/),
  error: z.string().regex(/^[A-Za-z]{1,40}$/),
  frames: z.array(z.string().regex(/^[\w$.<>-]{1,80} [\w.-]{1,60}:\d{1,9}:\d{1,9}$/)).max(30)
});
export type CrashReport = z.output<typeof crashReport>;
export const deletionProof = z.strictObject({ user: z.string().max(64), proof: uuid });
export const passwordChange = z.strictObject({
  current: z.string().min(1).max(128),
  next: z.string().min(8).max(128)
});
export const historyQuery = z.object({
  after: z.coerce.number().int().min(0).max(newest).default(0).meta({ description: '上一次拿到的 cursor，第一次用 0' }),
  before: z.coerce
    .number()
    .int()
    .min(1)
    .max(newest)
    .optional()
    .meta({ description: `先看最新的时候用，只取这个位置以前的。第一次用 ${newest}，再往前用上一次拿到的 earlier` })
});

const wav = { type: 'audio/wav', description: '一段声音' };
const events = {
  type: 'text/event-stream',
  description:
    '只通知有变化，不含内容。change：会话变了，去取一次历史。account：别的手机或网页改了开关（settings）、会话列表（conversations）或删过内容（data），和上次不同的那一项要重新读。unavailable：要重新连。连上后会马上各收到一次现在的状态'
};
const candidate = (action: string, summary: string): Operation => ({
  id: `candidate_${action}`,
  method: 'post',
  path: `/candidates/:id/${action}`,
  summary,
  body: candidateDecision,
  answers: { 200: answers.decision },
  errors: ['changed']
});

export const operations: readonly Operation[] = [
  // ── Login ──
  {
    id: 'login',
    method: 'post',
    path: '/login',
    summary: '登录，拿到一对令牌',
    open: true,
    body: phoneLogin,
    answers: { 200: answers.appTokens },
    errors: ['wrong_password', 'registration_closed', 'new_password_needed', 'name_taken', 'weak_password', 'too_many'],
    means: { 401: 'wrong_password', 403: 'registration_closed', 409: 'name_taken' }
  },
  {
    id: 'refresh',
    method: 'post',
    path: '/login/refresh',
    summary: '用刷新令牌换新的一对。同一时间只发一个，两个同时换可能被当成令牌被盗',
    open: true,
    body: refreshRequest,
    answers: { 200: answers.appTokens },
    errors: ['signed_out']
  },
  {
    id: 'signup_state',
    method: 'get',
    path: '/register',
    summary: '能不能注册，要不要邀请码，能不能通过 Apple 登录。登录前读',
    open: true,
    answers: { 200: answers.signupState },
    errors: ['not_found']
  },
  {
    id: 'register',
    method: 'post',
    path: '/register',
    summary: '用账号名和口令注册，注册完就登录了。先给用户看说明，同意了再发',
    open: true,
    body: phoneRegister,
    answers: { 201: answers.appTokens },
    errors: [
      'registration_closed',
      'invitation_refused',
      'adults_only',
      'notice_changed',
      'name_taken',
      'weak_password',
      'too_many',
      'not_found'
    ],
    means: { 409: 'name_taken' }
  },
  {
    id: 'apple_login',
    method: 'post',
    path: '/login/apple',
    summary: '通过 Apple 登录。token 是 Apple 给的身份令牌，nonce 是随机原文，向 Apple 请求时放的是它的 SHA-256',
    open: true,
    body: appleLogin,
    answers: { 200: answers.appTokens },
    errors: ['signup_needed', 'apple_refused', 'too_many', 'not_found'],
    means: { 401: 'apple_refused' }
  },
  {
    id: 'apple_register',
    method: 'post',
    path: '/register/apple',
    summary: '用 Apple 账号注册，不用想账号名和口令。这个 Apple 账号注册过就直接登录',
    open: true,
    body: appleRegister,
    answers: { 201: answers.appTokens },
    errors: [
      'registration_closed',
      'invitation_refused',
      'adults_only',
      'notice_changed',
      'apple_refused',
      'too_many',
      'not_found'
    ],
    means: { 401: 'apple_refused' }
  },
  {
    id: 'handoff',
    method: 'post',
    path: '/sessions/handoff',
    summary:
      '给本人的另一台设备（例如手表）要一个登录用的码。两分钟内有效，只能用一次，再要一个时前一个作废。refresh 也会换掉，所以要之前先换一次令牌，用刚换到的那个来要',
    open: true,
    body: refreshRequest,
    answers: { 201: answers.handoffCode },
    errors: ['signed_out', 'changed', 'too_many']
  },
  {
    id: 'handoff_login',
    method: 'post',
    path: '/login/handoff',
    summary: '用另一台手机要来的一次性的码登录同一个账号，不用输口令',
    open: true,
    body: handoffLogin,
    answers: { 200: answers.appTokens },
    errors: ['handoff_refused', 'too_many'],
    means: { 401: 'handoff_refused' }
  },
  { id: 'logout', method: 'post', path: '/logout', summary: '退出这台手机的登录', answers: null },
  {
    id: 'notice',
    method: 'get',
    path: '/notice',
    summary: '现在的说明是哪一版，工作人员能不能看到聊天。登录前也能读',
    open: true,
    answers: { 200: answers.noticeState }
  },
  {
    id: 'agree',
    method: 'post',
    path: '/notice',
    summary: '同意现在的说明。编号对不上，就是 App 里的说明旧了，请用户更新 App',
    body: noticeAgreement,
    answers: null,
    errors: ['notice_changed'],
    means: { 409: 'notice_changed' }
  },
  {
    id: 'recovery_code',
    method: 'post',
    path: '/recovery-code',
    summary:
      '领取恢复码。登录后先不带口令领一次，已经有了会返回 changed，没有口令的账号也是。丢了要重领就带上口令，旧的马上失效',
    body: recoveryCodeRequest,
    answers: { 201: answers.recoveryCode },
    errors: ['wrong_password', 'too_many', 'changed'],
    means: { 403: 'wrong_password' }
  },
  {
    id: 'recover',
    method: 'post',
    path: '/recover',
    summary: '忘了口令时，用账号名和恢复码设新口令。这个账号的登录全部结束，答复里是新的恢复码',
    open: true,
    body: recoveryRequest,
    answers: { 200: answers.recoveryCode },
    errors: ['wrong_password', 'weak_password', 'too_many'],
    means: { 401: 'wrong_password' }
  },
  {
    id: 'change_password',
    method: 'post',
    path: '/password',
    summary: '改口令。其他登录马上失效，这台手机不受影响。没有口令的账号返回 changed',
    body: passwordChange,
    answers: null,
    errors: ['wrong_password', 'weak_password', 'too_many', 'changed'],
    means: { 403: 'wrong_password' }
  },
  {
    id: 'logins',
    method: 'get',
    path: '/sessions',
    summary: '这个账号的全部登录',
    answers: { 200: z.array(answers.loginRecord) }
  },
  {
    id: 'rename_login',
    method: 'put',
    path: '/sessions/:id',
    summary: '给一个登录改名',
    body: renameRequest,
    answers: null,
    errors: ['not_found']
  },
  {
    id: 'stop_login',
    method: 'delete',
    path: '/sessions/:id',
    summary: '停用一个登录，也用来解绑小智设备',
    answers: null,
    errors: ['not_found']
  },
  {
    id: 'emergency_contact',
    method: 'get',
    path: '/contact',
    summary: '注册时填的紧急联系人。这是别人的姓名和电话，App 不要存。会话列表里没有 contact 的账号返回 not_found',
    answers: { 200: answers.emergencyContact },
    errors: ['not_found']
  },
  {
    id: 'replace_contact',
    method: 'put',
    path: '/contact',
    summary:
      '换一个紧急联系人，规则和注册时一样。用户说过已经告诉对方并征得同意，才能发。恢复过备份的，内容不变也要发一次，算核对过',
    body: contactRequest,
    answers: null,
    errors: ['not_found']
  },
  // ── Conversations ──
  {
    id: 'conversations',
    method: 'get',
    path: '/conversations',
    summary: '会话列表，新的在前',
    answers: { 200: answers.conversations }
  },
  {
    id: 'start_conversation',
    method: 'post',
    path: '/conversations',
    summary: '新建一个会话',
    answers: { 201: answers.created }
  },
  {
    id: 'remove_conversation',
    method: 'delete',
    path: '/conversations/:id',
    summary: '删除一个会话，和只来自它的记忆',
    answers: null,
    errors: ['not_found']
  },
  {
    id: 'history',
    method: 'get',
    path: '/conversations/:id/turns',
    summary:
      '取消息和回复。从 after 往后取，一次最多 500 条。带上 before 就从最新的往前取，一次最多 100 条，每次里面仍是旧的在前',
    query: historyQuery,
    answers: { 200: answers.history },
    errors: ['not_found']
  },
  {
    id: 'send',
    method: 'post',
    path: '/conversations/:id/turns',
    summary: '发一条消息。编号由 App 生成，没收到回应时用同一个编号再发，只会保存一条',
    // Which model answers is the operator's choice, never the app's. Only the page has a player so far (MOMO-US-702).
    body: messageRequest.omit({ externalModel: true, player: true }),
    answers: { 202: answers.turnAccepted },
    errors: ['not_found', 'changed', 'removed', 'too_long']
  },
  {
    id: 'cancel',
    method: 'delete',
    path: '/conversations/:id/turns/:client',
    summary: '取消还没有回复的消息。client 是发送时的 client_message_id',
    answers: null,
    errors: ['not_found', 'changed']
  },
  {
    id: 'resume',
    method: 'post',
    path: '/conversations/:id/turns/:client/resume',
    summary: '让暂停的消息继续，只在用户点了以后调用',
    answers: null,
    errors: ['not_found', 'changed']
  },
  {
    id: 'events',
    method: 'get',
    path: '/conversations/:id/events',
    summary: '等一个会话和账号的变化。App 在前台时连着，退到后台就断开',
    answers: { 200: events },
    errors: ['not_found']
  },
  {
    id: 'account_events',
    method: 'get',
    path: '/events',
    summary: '没有打开会话时，等账号的变化。只有 account 和 unavailable 两种事件',
    answers: { 200: events }
  },
  {
    id: 'feedback',
    method: 'put',
    path: '/replies/:reply/feedback',
    summary: '对一条回复提意见，或对安全提示申诉',
    body: replyFeedbackRequest,
    answers: { 200: answers.replyFeedback },
    errors: ['not_found']
  },
  {
    id: 'withdraw_feedback',
    method: 'delete',
    path: '/replies/:reply/feedback',
    summary: '撤回意见',
    answers: null,
    errors: ['not_found']
  },
  // ── Companion, voices and reading aloud ──
  {
    id: 'change_agent',
    method: 'put',
    path: '/agent',
    summary: '改 Momo 的名字、说明、语气和声音',
    body: agentEdit,
    answers: { 200: answers.agentProfile },
    errors: ['not_found', 'changed']
  },
  {
    id: 'channels',
    method: 'get',
    path: '/channels',
    summary: '朗读、录音和主动开口能不能用、开着没有、内容发给谁，还有 Momo 在等回答的那一句',
    answers: { 200: answers.channels }
  },
  {
    id: 'switch_speech',
    method: 'put',
    path: '/speech',
    summary: '打开或关掉朗读',
    body: speechSwitch,
    answers: null,
    errors: ['not_found', 'changed']
  },
  {
    id: 'speech_ticket',
    method: 'post',
    path: '/speech/:reply',
    summary: '为一条普通回复取朗读的编号',
    answers: { 200: answers.speechTicket },
    errors: ['not_found', 'limit_reached'],
    means: { 409: 'limit_reached' }
  },
  {
    id: 'audio',
    method: 'get',
    path: '/audio/:id',
    summary: '取声音，边下边播。只能取一次',
    answers: { 200: wav },
    errors: ['not_found', 'limit_reached'],
    means: { 409: 'limit_reached' }
  },
  {
    id: 'stop_audio',
    method: 'delete',
    path: '/audio/:id',
    summary: '停止朗读',
    answers: null,
    errors: ['not_found']
  },
  {
    id: 'transcribe',
    method: 'post',
    path: '/transcribe',
    summary:
      '把一段录音转成文字，不保存录音。请求体是 16 kHz 单声道的 32 位浮点数（小端），最长 90 秒。同一个账号同时最多转两段，再多的答 busy，等前面的转完再发',
    answers: { 200: answers.transcript },
    errors: ['not_found', 'too_long', 'invalid_audio', 'limit_reached'],
    means: { 400: 'invalid_audio', 429: 'limit_reached' }
  },
  {
    id: 'voices',
    method: 'get',
    path: '/voices',
    summary: '可以选的声音',
    answers: { 200: answers.voices },
    errors: ['not_found']
  },
  {
    id: 'voice_sample',
    method: 'post',
    path: '/voices/sample',
    summary: '试听一个声音',
    body: voiceSample,
    answers: { 200: wav },
    errors: ['not_found', 'changed']
  },
  {
    id: 'switch_greeting',
    method: 'put',
    path: '/greeting',
    summary: '打开或关掉主动开口，只问用户确认过的安排',
    body: greetingSwitch,
    answers: null,
    errors: ['not_found', 'changed']
  },
  {
    id: 'resume_greeting',
    method: 'post',
    path: '/greeting/resume',
    summary: '暂停以后恢复主动开口',
    answers: null,
    errors: ['not_found']
  },
  {
    id: 'read_greeting',
    method: 'post',
    path: '/greeting/:id/read',
    summary: '标记问句已读。不算回答，也不会收起',
    answers: null,
    errors: ['not_found']
  },
  {
    id: 'dismiss_greeting',
    method: 'post',
    path: '/greeting/:id/dismiss',
    summary: '别再问这件。编号是 channels 里 inbox 的',
    answers: null,
    errors: ['not_found']
  },
  // ── Memory ──
  {
    id: 'memory',
    method: 'get',
    path: '/memory',
    summary: '记住了什么、什么在等确认、开关的状态',
    answers: { 200: answers.memoryStatus }
  },
  {
    id: 'switch_memory',
    method: 'put',
    path: '/memory',
    summary: '打开或关掉长期记忆',
    body: switchRequest,
    answers: null
  },
  {
    id: 'memory_features',
    method: 'put',
    path: '/memory/features',
    summary: '分别打开或关掉经历、习惯、身边的人、生活习惯',
    body: memoryFeatures,
    answers: null,
    errors: ['changed']
  },
  {
    id: 'onboarding',
    method: 'post',
    path: '/onboarding',
    summary: '第一次使用时对记忆开关的选择，或者跳过',
    body: onboardingChoice,
    answers: null,
    errors: ['changed']
  },
  {
    id: 'onboarding_hint',
    method: 'post',
    path: '/onboarding/hint',
    summary: '跳过说明的人发出一条能记住的事以后，要不要提醒一次',
    body: onboardingHint,
    answers: { 200: answers.onboardingHintResult }
  },
  candidate('confirm', '同意记住这一条'),
  candidate('reject', '不要记住这一条'),
  candidate('edit', '改了再决定'),
  candidate('end', '这件事已经结束'),
  candidate('withdraw', '不再使用这一条'),
  {
    id: 'add_person',
    method: 'post',
    path: '/people',
    summary: '自己添加一个身边的人',
    body: manualPerson,
    answers: { 201: z.looseObject({ id: uuid }) },
    errors: ['changed']
  },
  {
    id: 'edit_person',
    method: 'post',
    path: '/people/:id',
    summary: '改名、改称呼，或者合并两个人',
    body: personEdit,
    answers: { 200: answers.decision },
    errors: ['changed']
  },
  {
    id: 'edit_note',
    method: 'post',
    path: '/notes/:id',
    summary: '改写一条自己要求记住的事',
    body: noteEdit,
    answers: { 200: answers.noteSaved },
    errors: ['changed']
  },
  // ── Deleting, exporting, complaints ──
  {
    id: 'preview_deletion',
    method: 'post',
    path: '/deletions/preview',
    summary: '删除前看一眼会删掉什么',
    body: deletionScope,
    answers: { 200: answers.deletionPlan },
    errors: ['not_found']
  },
  {
    id: 'delete',
    method: 'post',
    path: '/deletions',
    summary: '确认删除。key 是 all 时删掉整个账号的内容，所有登录随之失效',
    body: deletionRequest,
    answers: { 201: answers.deletionReceipt },
    errors: ['changed']
  },
  {
    id: 'deletion_status',
    method: 'post',
    path: '/deletions/:id/status',
    summary: '用凭证查删除进度，不用登录',
    open: true,
    body: deletionProof,
    answers: { 200: answers.deletionStatus },
    errors: ['not_found']
  },
  {
    id: 'export',
    method: 'post',
    path: '/exports',
    summary: '开始导出自己的全部数据',
    answers: { 202: answers.exportTicket }
  },
  {
    id: 'export_file',
    method: 'get',
    path: '/exports/:id',
    summary: '取导出的文件。还没好时返回 202',
    answers: { 200: z.looseObject({}), 202: answers.exportPending },
    errors: ['not_found']
  },
  {
    id: 'complain',
    method: 'post',
    path: '/complaints',
    summary: '投诉或申诉，回执里有编号和答复期限',
    body: complaintRequest,
    answers: { 201: answers.complaintReceipt },
    errors: ['limit_reached'],
    means: { 429: 'limit_reached' }
  },
  {
    id: 'complaints',
    method: 'get',
    path: '/complaints',
    summary: '自己提过的投诉和申诉',
    answers: { 200: z.array(answers.complaintRecord) }
  },
  {
    id: 'report_crash',
    method: 'post',
    path: '/crashes',
    summary: 'App 崩溃以后，下次打开时报告出错的位置。不含报错的文字，也不记是谁',
    body: crashReport,
    answers: null
  },
  // ── Xiaozhi devices ──
  {
    id: 'devices',
    method: 'get',
    path: '/devices',
    summary: '绑定的小智设备，和绑定时要填的地址',
    answers: { 200: answers.devices }
  },
  {
    id: 'link_device',
    method: 'post',
    path: '/devices',
    summary: '用设备上显示的六位数字绑定',
    body: deviceBinding,
    answers: { 201: answers.created },
    errors: ['not_found', 'changed', 'too_many']
  },
  {
    id: 'change_device',
    method: 'put',
    path: '/devices/:id',
    summary: '改一台设备的开关，或者重新同意录音的接收方',
    body: deviceSettings,
    answers: null,
    errors: ['not_found', 'changed']
  },
  {
    id: 'display_ticket',
    method: 'post',
    path: '/devices/tickets',
    summary: '要一张绑定圆屏的票，用蓝牙交给圆屏。15 分钟内有效，只能用一次',
    body: displayTicket,
    answers: { 201: answers.displayTicketMade },
    errors: ['changed', 'too_many']
  },
  {
    id: 'display_secret',
    method: 'post',
    path: '/devices/:id/secret',
    summary: '要一个只对这次蓝牙连接有效的密钥，用来向自己绑定的圆屏证明身份',
    body: displayConnection,
    answers: { 200: answers.displaySecret },
    errors: ['not_found', 'too_many']
  }
];
