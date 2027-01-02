import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { LoaderCircle, Mic, MicOff, Phone, PhoneOff, X } from 'lucide-react';
import { chatApi, keepAsking, limit, RequestError, unanswered } from './chat-api';
import { notify } from './overlays';
import { forBuild, serverBuild, type Wording } from './server-build';
import type { UiLanguage } from './i18n';
import type { CaptureProblem } from './voice-detector';
import { speakerDimensions, usableSpeakerAudio, type SpeakerVerifier } from './speaker-verification';
import type { Channels, SpeakerModel, Transcript } from '@meetmomo/momo-contract';

const table = {
  'zh-CN': {
    call: '连续对话',
    record: '录音',
    finish: '结束录音',
    cancel: '取消录音',
    mute: '静音',
    unmute: '取消静音',
    muted: '已静音',
    starting: '正在开启麦克风',
    sending: '发送中',
    waiting: '连接中断，恢复后发送',
    offline: '连接中断，语音已停止。请核对会话记录。',
    unsent: '连接中断，录音没有发出去。请重新录音。',
    closed: '语音输入现在用不了，已停止收音。没发出去的已丢弃。',
    gone: '这个会话现在用不了，已停止收音。没发出去的已丢弃。',
    changed: '会话内容或设置有变化，已停止收音。没发出去的已丢弃。',
    other: '正在发送另一条消息，语音已停止。没发出去的已丢弃。',
    hangup: '挂断',
    recording: '录音中',
    calling: '通话中',
    transcribing: '识别中',
    permission: '麦克风不可用',
    unsupported: '浏览器不支持录音',
    detector: '语音检测不可用',
    unavailable: '本机语音输入未启用',
    duration: '录音超过 90 秒',
    empty: '没有听清，请重新录音',
    failed: '语音识别失败',
    timeout: '语音识别超时',
    overflow: '识别文字超过 2000 字',
    verifying: '验证声音中',
    speakerFailure: '本机声纹模型不可用，已停止收音。请检查模型后重新录入。',
    speakerTimeout: '本机声纹验证超时，已停止收音。请重新录入。',
    speakerRequired: '请先完成 3 段本机声纹录入',
    speakerRejected: '这段声音未通过本机声纹验证，已丢弃，请重说',
    speakerAmbiguous: '无法确定是哪位说话者，这段声音已丢弃，请单独重说'
  },
  en: {
    call: 'Continuous conversation',
    record: 'Record',
    finish: 'Finish recording',
    cancel: 'Cancel recording',
    mute: 'Mute',
    unmute: 'Unmute',
    muted: 'Muted',
    starting: 'Opening microphone',
    sending: 'Sending',
    waiting: 'Offline. Will send later',
    offline: 'Connection lost. Voice stopped. Check your chat history.',
    unsent: 'Connection lost. The recording was not sent. Record again.',
    closed: 'Voice input is not available right now. The microphone is off. What was not sent was discarded.',
    gone: 'This conversation is not available right now. The microphone is off. What was not sent was discarded.',
    changed: 'This conversation or its settings changed. The microphone is off. What was not sent was discarded.',
    other: 'Another message is being sent, so voice stopped. What was not sent was discarded.',
    hangup: 'Hang up',
    recording: 'Recording',
    calling: 'Call active',
    transcribing: 'Transcribing',
    permission: 'Microphone unavailable',
    unsupported: 'Recording is not supported',
    detector: 'Speech detection unavailable',
    unavailable: 'Local voice input is not enabled',
    duration: 'Recording is longer than 90 seconds',
    empty: 'No speech detected. Record again.',
    failed: 'Transcription failed',
    timeout: 'Transcription timed out',
    overflow: 'The transcription is longer than 2,000 characters',
    verifying: 'Checking voice',
    speakerFailure: 'Local speaker verification failed. The microphone is off. Check the model and enroll again.',
    speakerTimeout: 'Speaker verification timed out. The microphone is off. Enroll again.',
    speakerRequired: 'Record three local voice samples before starting a call',
    speakerRejected: 'This voice did not pass local speaker verification and was discarded. Please try again',
    speakerAmbiguous:
      'The speaker could not be identified, so this segment was discarded. Please speak alone and try again'
  }
} as const;
// The speaker wording stays as it is: the server build never shows voiceprint controls (MOMO-US-407 opens them).
export const voiceWording: Wording<typeof table> = {
  table,
  server: {
    'zh-CN': { unavailable: '语音输入现在用不了' },
    en: { unavailable: 'Voice input is not available right now' }
  }
};
const copy = forBuild(voiceWording);
// What a pet whose conversation is closed says about the microphone (MOMO-US-608). After `failed` the reason stands here.
export type CallState = 'starting' | 'calling' | 'muted' | 'failed';
export const callSign = (language: UiLanguage, state: Exclude<CallState, 'failed'>) => copy[language][state];

type Status = 'verifying' | 'starting' | 'recording' | 'calling' | 'transcribing' | 'sending' | 'waiting' | 'muted';
// What ends voice from outside. The place where its sentence would stand often goes with it, so these are said in passing.
// `gone`: the login ended, or the conversation was removed. Often nobody knows which.
const outside = ['closed', 'gone', 'changed', 'other'] as const;
type Outside = (typeof outside)[number];
type Problem =
  | Outside
  | CaptureProblem
  | 'empty'
  | 'failed'
  | 'timeout'
  | 'overflow'
  | 'offline'
  | 'unsent'
  | 'speakerFailure'
  | 'speakerTimeout'
  | 'speakerRequired'
  | 'speakerRejected'
  | 'speakerAmbiguous';
type VoiceMode = 'call' | 'record';
// `offline` ends a call only. Without a reason it was the person who ended it, and nothing is said.
export type StopVoice = (reason?: 'offline' | Outside) => void;
// `keep`, for a recording: sends again what got no clear answer, once the connection is back. The signal says that the
// person took the recording back.
export type VoiceSubmit = (
  spoken: Transcript,
  recording: Blob,
  signal: AbortSignal,
  keep?: (send: (withdrawn: AbortSignal) => Promise<void>) => Promise<void>
) => Promise<void>;
// How long a recording waits for the connection after 结束录音. Later nobody expects it to go out by itself any more.
const patienceMs = 120_000;
// Nothing was sent, and why.
class Unsent extends Error {
  constructor(readonly problem: 'unsent' | 'closed') {
    super();
  }
}
// Out of time reads the same whether the server says so or this page.
const late = (error: unknown) =>
  error instanceof RequestError ? error.status === 504 : (error as Error | undefined)?.name === 'TimeoutError';
// What the server makes of a recording.
async function hear(path: string, samples: Float32Array, ms: number, page: AbortSignal) {
  const { signal, end } = limit(ms, page);
  try {
    const result = await fetch(`${chatApi}${path}`, {
      method: 'POST',
      cache: 'no-store',
      mode: 'same-origin',
      redirect: 'error',
      headers: { 'X-Momo': 'chat', 'Content-Type': 'application/octet-stream' },
      body: new Float32Array(samples),
      signal
    });
    if (!result.ok) throw new RequestError(result.status, (await result.json().catch(() => null))?.error);
    return await result.json();
  } catch (error) {
    // Some browsers only say that it was given up, and not why.
    throw signal.aborted ? signal.reason : error;
  } finally {
    end();
  }
}
export async function localSpeakerEmbedding(samples: Float32Array, model: SpeakerModel, signal: AbortSignal) {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) throw new Error('Local verification only');
  signal.throwIfAborted();
  const { embedding, model: used } = await hear('/speaker-embedding', samples, 5000, signal);
  signal.throwIfAborted();
  if (
    used !== model ||
    !Array.isArray(embedding) ||
    embedding.length !== speakerDimensions ||
    !embedding.every(Number.isFinite)
  )
    throw new Error('Invalid speaker response');
  const vector = Float32Array.from(embedding);
  if (!vector.every(Number.isFinite) || Math.hypot(...vector) < 1e-9) throw new Error('Invalid speaker vector');
  return vector;
}

async function transcribe(samples: Float32Array, signal: AbortSignal): Promise<Transcript> {
  if (!samples.length) return { text: '' };
  const { text, mood } = (await hear('/transcribe', samples, 30_000, signal)) as Transcript;
  if (typeof text !== 'string') throw new Error();
  return { text: text.trim(), ...(mood && { mood }) };
}

function wav(samples: Float32Array) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, value: string) =>
    [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index++) {
    const value = Math.max(-1, Math.min(1, samples[index] ?? 0));
    view.setInt16(44 + index * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function VoiceControl({
  label,
  title = label,
  disabled,
  hangup,
  onClick,
  children
}: {
  label: string;
  title?: string;
  disabled?: boolean;
  hangup?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={hangup ? 'voice-icon voice-hangup' : 'voice-icon'}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function VoiceInput({
  language,
  submit,
  cancel,
  onActiveChange,
  onCallChange,
  onStateChange,
  allowed,
  offline,
  shown,
  scope,
  visible,
  speaker,
  speakerEnabled,
  onSpeakerChanged,
  speakerModel,
  playing
}: {
  language: UiLanguage;
  submit: VoiceSubmit;
  cancel: RefObject<StopVoice>;
  onActiveChange: (active: boolean) => void;
  onCallChange: (active: boolean) => void;
  onStateChange?: (state?: CallState) => void;
  // Whether the server takes recordings. Undefined when the page does not know, or no longer.
  allowed?: boolean;
  offline: boolean;
  // Whether there is room for the controls. They come and go, and what is recorded must not go with them unsaid.
  shown: boolean;
  // The receiver and the version of the conversation that were there when it began.
  scope: string;
  visible: boolean;
  speaker?: SpeakerVerifier;
  speakerEnabled: boolean;
  onSpeakerChanged?: () => void;
  speakerModel?: SpeakerModel;
  playing: boolean;
}) {
  const text = copy[language];
  const available = !!allowed && !offline;
  const [mode, setMode] = useState<VoiceMode>();
  const [status, setStatus] = useState<Status>();
  const [problem, setProblem] = useState<Problem>();
  const current = useRef<{
    controller: AbortController;
    // Pressed 取消录音. What ends a recording otherwise leaves a message alone that is on its way.
    withdrawn: AbortController;
    mode: VoiceMode;
    scope: string;
    finish?: () => void;
    verified?: SpeakerVerifier;
    model?: SpeakerModel;
  } | null>(null);
  const playback = useRef({ active: false, lastEnd: -Infinity });
  useLayoutEffect(() => {
    if (playback.current.active && !playing) playback.current.lastEnd = performance.now();
    playback.current.active = playing;
  }, [playing]);
  const actions = useRef({ submit, onActiveChange, onCallChange, onSpeakerChanged, text, visible, available });
  useLayoutEffect(() => {
    actions.current = { submit, onActiveChange, onCallChange, onSpeakerChanged, text, visible, available };
  });
  // Whether the page was without the server at any time while a recording was on its way.
  const cut = useRef(false);
  // Something came through again, so a recording that waits asks at once.
  const reached = useRef(() => {});
  useLayoutEffect(() => {
    if (!available) cut.current = true;
    if (allowed) reached.current();
  }, [allowed, available]);

  function release() {
    const active = current.current;
    current.current = null;
    if (active) {
      active.controller.abort();
      actions.current.onActiveChange(false);
      if (active.mode === 'call') {
        active.verified?.endIdentityCall();
        actions.current.onCallChange(false);
      }
      if (active.verified) {
        active.verified.setEnabled(false);
        actions.current.onSpeakerChanged?.();
      }
    }
  }

  function withdraw() {
    current.current?.withdrawn.abort();
    stop();
  }

  function stop(problem?: Problem) {
    release();
    setMode(undefined);
    setStatus(undefined);
    // Nor does anybody see what stands in a conversation that is not on the screen.
    const passing = problem && (!actions.current.visible || outside.some(reason => reason === problem));
    if (passing) notify.failed(actions.current.text[problem]);
    setProblem(passing ? undefined : problem);
  }

  useLayoutEffect(() => {
    const active = current.current;
    if (!active) return;
    // Ordinary calls can remain in the background. A verified call belongs to this screen and model.
    if (!visible && (active.mode === 'record' || active.verified)) return stop();
    if (allowed === false) return stop('closed');
    if (active.scope !== scope) return stop('changed');
    // A recording goes on without the connection, up to its 90 seconds. It stays on this page until the person ends it and
    // the server says again that it listens. A call sends by itself, so it ends when nobody knows that any more.
    if (active.mode !== 'call') return;
    if (!available) return stop('offline');
    if (active.verified && (active.model !== speakerModel || active.verified !== speaker || !speaker?.enrolled))
      return stop('speakerFailure');
    if (!!active.verified !== speakerEnabled) stop('changed');
  }, [allowed, available, scope, visible, speakerEnabled, speaker, speakerModel, speaker?.enrolled]);
  // What went wrong before says nothing about the next message or another receiver.
  useLayoutEffect(() => setProblem(undefined), [shown, scope]);

  useLayoutEffect(() => {
    const cancelActive: StopVoice = reason => {
      if (current.current && !(reason === 'offline' && current.current.mode === 'record')) stop(reason);
    };
    const offline = () => cancelActive('offline');
    const leave = () => cancelActive();
    cancel.current = cancelActive;
    window.addEventListener('offline', offline);
    window.addEventListener('pagehide', leave);
    return () => {
      cancel.current = () => {};
      window.removeEventListener('offline', offline);
      window.removeEventListener('pagehide', leave);
      release();
    };
  }, [cancel]);

  function mute() {
    // Keep ownership of the call, but never reuse the detector or queue after unmuting.
    current.current?.controller.abort();
    setStatus('muted');
  }

  async function start(nextMode: VoiceMode) {
    if (!available || !visible) return;
    if (
      nextMode === 'call' &&
      speakerEnabled &&
      (!speakerModel || !speaker?.enrolled || speaker.embeddingModel !== speakerModel)
    ) {
      setProblem('speakerRequired');
      return;
    }
    const previous = current.current;
    if (previous && !previous.controller.signal.aborted) return;
    const controller = new AbortController();
    const withdrawn = new AbortController();
    const verified = nextMode === 'call' && speakerEnabled ? speaker : undefined;
    current.current = { controller, withdrawn, mode: nextMode, scope, verified, model: speakerModel };
    if (!previous) {
      actions.current.onActiveChange(true);
      if (nextMode === 'call') {
        verified?.beginIdentityCall();
        actions.current.onCallChange(true);
      }
    }
    const { signal } = controller;
    const manual = nextMode === 'record';
    setMode(nextMode);
    setStatus('starting');
    setProblem(undefined);
    const fail = (nextProblem: Problem) => {
      if (!signal.aborted) stop(nextProblem);
    };
    // Transcribe concurrently, but dispatch in speech order and wait only for the HTTP acknowledgement.
    let queue = Promise.resolve();
    let pending = 0;
    // The server hears two recordings of an account at a time and refuses a third. Later words wait here.
    const hearing: Promise<unknown>[] = [];
    let patience = signal;
    let until = Infinity;
    // Until the server answers again and says that it listens. What was recorded stays here meanwhile.
    async function back(rest = 0) {
      setStatus('waiting');
      if (rest && !patience.aborted) {
        const resting = limit(rest, patience).signal;
        await new Promise(resolve => resting.addEventListener('abort', resolve));
      }
      let channels: Channels | undefined;
      for (let again = true; again;) {
        const asking = limit(patienceMs, patience);
        reached.current = asking.end;
        channels = await keepAsking<Channels>('/channels', asking.signal).catch(() => undefined);
        again = !channels && asking.signal.aborted && !patience.aborted;
        asking.end();
      }
      signal.throwIfAborted();
      // The timers of a phone that sleeps stand still. Its clock does not.
      if (patience.aborted || Date.now() >= until) throw new Unsent('unsent');
      if (!channels?.available.input) throw new Unsent('closed');
    }
    // Does again what a lost connection cut off. Only for what does no harm twice: hearing a recording keeps nothing, and a
    // message has its number. What got through is paid for even if its answer was lost, and a connection that comes and goes
    // needs time to settle. So the tries lie further and further apart, and two minutes have room for seven.
    async function kept<T>(doing: Status, lost: (error: unknown, again: boolean) => boolean, run: () => Promise<T>) {
      for (let tries = 1, rest = 2000; ; tries++, rest = Math.min(rest * 2, 30_000)) {
        setStatus(doing);
        cut.current = !actions.current.available;
        try {
          return await run();
        } catch (error) {
          if (signal.aborted || !lost(error, tries > 1)) throw error;
        }
        await back(rest);
      }
    }
    // The server itself says 503 when nobody can hear the recording and 504 when that took too long. Both are final, and so
    // is no answer in time, unless the page was without the server meanwhile. Any other number from 500 on comes from what
    // stands in front of a server that is away. A try that was lost may still hold its place there, and then it is busy.
    const unheard = (error: unknown, again: boolean) => {
      if (!(error instanceof RequestError)) return error instanceof TypeError || (cut.current && late(error));
      if (error.status < 500) return again && error.code === 'busy';
      return cut.current || ![503, 504].includes(error.status);
    };
    // The same with a message: the server refuses its number while it still checks an earlier try.
    const unsaid = (error: unknown, again: boolean) =>
      unanswered(error) || (serverBuild && again && error instanceof RequestError && error.status === 409);
    async function hearRecording(samples: Float32Array) {
      patience = limit(patienceMs, signal).signal;
      until = Date.now() + patienceMs;
      if (samples.length && !actions.current.available) await back();
      return kept('transcribing', unheard, () => transcribe(samples, signal));
    }
    function segment(samples: Float32Array) {
      if (signal.aborted) return;
      pending++;
      setStatus(verified ? 'verifying' : 'transcribing');
      const before = hearing.length > 1 ? hearing.shift() : undefined;
      const result = (async () => {
        if (verified) {
          if (!speakerModel || !verified.enrolled || !verified.enabled || verified.embeddingModel !== speakerModel) {
            fail('speakerFailure');
            return undefined;
          }
          const audio = playback.current;
          // Exclude segments overlapping Momo's own audio, including the detector's end-of-speech delay.
          if (
            !usableSpeakerAudio(samples, false) ||
            audio.active ||
            performance.now() - audio.lastEnd < samples.length / 16 + 864
          ) {
            setProblem('speakerAmbiguous');
            return undefined;
          }
          const revision = verified.identityRevision;
          try {
            await before;
            const vector = await localSpeakerEmbedding(samples, speakerModel, signal);
            signal.throwIfAborted();
            if (!verified.enabled || !verified.enrolled || verified.embeddingModel !== speakerModel) throw new Error();
            const allowed =
              verified.identityEnabled &&
              verified.identityRevision === revision &&
              (await verified.identityCurrent?.());
            signal.throwIfAborted();
            const decision = verified.identifyEmbedding(vector, !!allowed && verified.identityRevision === revision);
            vector.fill(0);
            if (decision.kind === 'invalid') throw new Error();
            actions.current.onSpeakerChanged?.();
            if (decision.kind !== 'self') {
              setProblem(decision.kind === 'ambiguous' ? 'speakerAmbiguous' : 'speakerRejected');
              return undefined;
            }
            setProblem(undefined);
            setStatus('transcribing');
          } catch (error) {
            fail(late(error) ? 'speakerTimeout' : 'speakerFailure');
            return undefined;
          }
        }
        await before;
        signal.throwIfAborted();
        const spoken = await (manual ? hearRecording(samples) : transcribe(samples, signal));
        if (spoken.text.length > 2000) fail('overflow');
        return spoken;
      })().catch(error => {
        fail(error instanceof Unsent ? error.problem : late(error) ? 'timeout' : 'failed');
        return undefined;
      });
      hearing.push(result);
      queue = queue
        .then(async () => {
          const spoken = await result;
          if (signal.aborted) return;
          if (spoken?.text) {
            const keep = (send: (withdrawn: AbortSignal) => Promise<void>) =>
              kept('sending', unsaid, () => send(withdrawn.signal));
            await actions.current.submit(spoken, wav(samples), signal, manual ? keep : undefined);
          }
          if (signal.aborted) return;
          pending--;
          if (manual) stop(spoken?.text ? undefined : 'empty');
          else if (!pending) setStatus('calling');
        })
        .catch(() => {
          // The transcript reports a rejected or unconfirmed submission.
          if (!signal.aborted) stop();
        });
    }
    try {
      const { capture } = await import('./voice-detector');
      if (signal.aborted) return;
      const finish = await capture(
        signal,
        manual,
        () => {
          if (!signal.aborted)
            setStatus(previous => (previous === 'starting' ? (manual ? 'recording' : 'calling') : previous));
        },
        segment,
        fail
      );
      if (finish && !signal.aborted && current.current) current.current.finish = finish;
    } catch {
      fail('detector');
    }
  }

  function finish() {
    const active = current.current;
    if (!active?.finish) return;
    const done = active.finish;
    active.finish = undefined;
    setStatus('transcribing');
    done();
  }

  const muted = status === 'muted';
  const state = muted || status === 'starting' ? status : status ? 'calling' : problem ? 'failed' : undefined;
  useLayoutEffect(() => {
    onStateChange?.(state);
    return () => onStateChange?.();
  }, [state, onStateChange]);
  const sending = status === 'transcribing' || status === 'sending';
  const waiting = status === 'waiting' || (sending && !available);
  const working = sending || waiting;
  const entry = { disabled: !available, title: available ? undefined : text.unavailable };
  const callEntry = {
    ...entry,
    disabled: !available || (speakerEnabled && (!speakerModel || !speaker?.enrolled)),
    title: !available ? text.unavailable : speakerEnabled && !speaker?.enrolled ? text.speakerRequired : undefined
  };

  if (!shown) return null;
  return (
    <>
      {/* A server without voice input shows no voice controls, not disabled ones. */}
      {!mode ? (
        (!serverBuild || allowed) && (
          <div className="voice-buttons">
            <VoiceControl label={text.call} {...callEntry} onClick={() => void start('call')}>
              <Phone size={18} />
            </VoiceControl>
            <VoiceControl label={text.record} {...entry} onClick={() => void start('record')}>
              <Mic size={18} />
            </VoiceControl>
          </div>
        )
      ) : (
        <div className="voice-input">
          {mode === 'call' ? (
            <>
              <VoiceControl label={text.hangup} hangup onClick={() => stop()}>
                <PhoneOff size={18} />
              </VoiceControl>
              <VoiceControl label={muted ? text.unmute : text.mute} onClick={muted ? () => void start('call') : mute}>
                {muted ? <Mic size={18} /> : <MicOff size={18} />}
              </VoiceControl>
            </>
          ) : (
            <>
              {(status !== 'sending' || waiting) && (
                <VoiceControl label={text.cancel} onClick={withdraw}>
                  <X size={18} />
                </VoiceControl>
              )}
              <VoiceControl label={text.finish} disabled={working || status === 'starting'} onClick={finish}>
                {working ? <LoaderCircle size={18} className="chat-spinner" /> : <Mic size={18} />}
              </VoiceControl>
            </>
          )}
          <span role="status">{waiting ? text.waiting : status && text[status]}</span>
        </div>
      )}
      {problem && (
        <span className="voice-error" role="alert">
          {text[problem]}
        </span>
      )}
    </>
  );
}
