import { z } from 'zod';
import { apiErrors } from './api.js';
import { uuid } from './index.js';
import { reply } from './responses.js';

// Talking on a phone (MOMO-US-605): a WebSocket at /api/v1/voice. JSON messages and bare Opus packets go both ways. The
// same rules as for the rest of the interface: this only grows.
export const voicePath = '/voice';
export const resumeMs = 10_000;

const message = uuid.meta({ description: '这句话的编号。存成消息以后，就是它的 client_message_id' });
const text = z.string();

export const voiceSend = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('start'),
      receiver: z.string().max(40).optional().meta({
        description: '用户看过说明、同意由谁把录音转成文字：填 channels 里的 inputReceiver。那里没有就不填'
      }),
      conversation: uuid
        .optional()
        .meta({ description: '接着哪个会话聊。不填就用这次登录 30 分钟内的那个，没有就新开一个' }),
      resume: uuid.optional().meta({ description: '断线后重连：填 ready 里的 call。别的都不用填' })
    })
    .meta({ description: '连上后的第一条' }),
  z.object({ type: z.literal('listen'), mode: z.enum(['auto', 'manual', 'realtime']) }).meta({
    description:
      '开始听。auto：说完停一下就算一句，Momo 说话时不听。realtime：同上，但 Momo 说话时也听，用户开口就停下来，手机要自己消除回声。manual：按住说话，松开时发 release'
  }),
  z.object({ type: z.literal('release') }).meta({ description: '按住说话时松开了' }),
  z.object({ type: z.literal('interrupt') }).meta({ description: '别念了。回复的文字不受影响' }),
  z.object({ type: z.literal('check'), message }).meta({ description: '问一句话后来怎样了，会收到 checked' }),
  z.object({ type: z.literal('end') }).meta({ description: '挂断' })
]);
export type VoiceSend = z.output<typeof voiceSend>;

export const voiceReceive = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('ready'),
      call: uuid.meta({ description: '这次通话的编号，断线重连时用' }),
      resumed: z.boolean().meta({ description: '接上了原来的通话' }),
      resumeMs: z.number().int().meta({ description: '断线后多少毫秒内可以接上原来的通话' }),
      speakRate: z.number().int().meta({ description: '收到的声音的采样率' }),
      frameMs: z.number().int().meta({ description: '收到的每段声音多少毫秒' })
    })
    .meta({ description: '接通了，这以后才能发别的' }),
  z
    .object({
      type: z.literal('state'),
      state: z.enum(['listening', 'thinking', 'speaking']).meta({ description: '在听、在想、在说' }),
      message: message.optional()
    })
    .meta({
      description:
        '现在的状态。一句话说完马上收到 thinking，带着它的编号，这时还没有保存。接上原来的通话时，最近一句的 thinking 会再来一次，编号不变'
    }),
  z.object({ type: z.literal('heard'), message, text }).meta({ description: '听到的文字' }),
  z
    .object({ type: z.literal('reply'), message, reply_id: uuid, text, kind: reply.shape.kind })
    .meta({ description: '回复，和会话记录里的是同一条' }),
  z.object({ type: z.literal('speaking'), message, text }).meta({
    description:
      '开始念这段文字，后面是声音，到 quiet 为止。不一定是回复，也可能是提醒休息，或者在放歌，这时文字是《歌名》'
  }),
  z
    .object({
      type: z.literal('quiet'),
      message,
      why: z
        .enum(['done', 'interrupted', 'failed', 'off'])
        .meta({ description: 'done 念完了，interrupted 被打断，failed 中途出错，off 没有声音，看文字' })
    })
    .meta({ description: '念完了，或者不念' }),
  z
    .object({
      type: z.literal('checked'),
      message,
      state: z.enum(['stored', 'working', 'missing']).meta({
        description:
          'stored 已保存，去会话记录里等回复。working 还在处理，过一秒再问。missing 没有发出去，告诉用户，不要自动重发'
      }),
      conversation: uuid.optional().meta({ description: '保存在哪个会话里' })
    })
    .meta({ description: '对 check 的回答' }),
  z.object({ type: z.literal('alive') }).meta({
    description: '每 5 秒一条，没有别的可说时也有。12 秒什么都没收到，就当网络断了：关掉这条连接，带 resume 重连'
  }),
  z
    .object({ type: z.literal('problem'), error: z.string(), retry: z.boolean(), message: message.optional() })
    .meta({ description: '这一句没成，通话继续。代码见下表' }),
  z
    .object({ type: z.literal('end'), error: z.string(), retry: z.boolean() })
    .meta({ description: '没接通，或者通话结束，连接随后关闭。代码见下表' })
]);
export type VoiceReceive = z.output<typeof voiceReceive>;

// `retry` after a problem: whether saying the same again can help. After an end: whether connecting again can.
type VoiceErrors = Record<string, { retry: boolean; meaning: string }>;
export const voiceProblems = {
  no_speech: { retry: true, meaning: '没有听清，或者说到一半断线了，请用户再说一次' },
  too_long: { retry: false, meaning: '一口气说了超过 90 秒，请用户分开说' },
  text_too_long: { retry: false, meaning: '这段话太长，请用户分开说' },
  too_fast: { retry: true, meaning: '前面几句还没有回答完，等一下再说' },
  transcription_failed: { retry: true, meaning: '没能转成文字，请用户再说一次' },
  transcription_limit: { retry: false, meaning: '今天能听的次数用完了，明天再来，或者打字' },
  not_sent: { retry: true, meaning: '听到了，但没有存成消息，请用户再说一次' },
  notice_needed: {
    retry: false,
    meaning: '说明更新过，用户还没有同意，这句没有存下来。先请用户看过并同意，再接着说'
  },
  no_reply: { retry: false, meaning: '消息已经保存，这次没能回答。不要再说一遍，到会话记录里看' },
  speech_off: { retry: false, meaning: '没有念：用户没打开朗读，或者朗读的服务换了要重新同意。文字照常显示' },
  speech_limit: { retry: false, meaning: '没有念：今天朗读的额度用完了。文字照常显示' },
  speech_failed: { retry: false, meaning: '念到一半出错了。文字照常显示' }
} as const satisfies VoiceErrors;
export const voiceEnds = {
  hangup: { retry: false, meaning: '用户挂断了，或者说了「不聊了」「再见」这类话' },
  elsewhere: { retry: false, meaning: '同一个账号在另一台设备上接通了' },
  idle: { retry: false, meaning: '两分钟没有人说话，自动挂断' },
  call_ended: { retry: false, meaning: '断开太久，原来的通话已经挂断。请用户重新接通，不要自己开始录音' },
  flood: { retry: false, meaning: '发来的声音不对，或者比说话还快' },
  shutdown: { retry: true, meaning: '服务正在更新，过几秒再接通' },
  recording_unavailable: { retry: false, meaning: '这台服务器现在不能用语音' },
  recording_consent: { retry: false, meaning: '用户还没同意由现在的服务转文字，或者服务换了。先说明再请用户同意' },
  not_found: { retry: false, meaning: '没有这个会话，可能已经删除' },
  invalid_request: { retry: false, meaning: '发来的内容不对' },
  signed_out: { retry: false, meaning: apiErrors.signed_out.meaning },
  app_outdated: { retry: false, meaning: apiErrors.app_outdated.meaning },
  too_many: { retry: true, meaning: '连得太频繁，一分钟后再试' },
  busy: { retry: true, meaning: '服务器忙，过几秒再接通' }
} as const satisfies VoiceErrors;
export type VoiceProblem = keyof typeof voiceProblems;
export type VoiceEnd = keyof typeof voiceEnds;
