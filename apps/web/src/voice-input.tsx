import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { LoaderCircle, Mic, MicOff, Phone, PhoneOff, X } from 'lucide-react';
import { chatApi } from './chat-api';
import { forBuild, type Wording } from './server-build';
import { serviceNames, type UiLanguage } from './i18n';
import type { CaptureProblem } from './voice-detector';
import { speakerDimensions, usableSpeakerAudio, type SpeakerVerifier } from './speaker-verification';
import type { ExternalService, SpeakerModel } from '@meetmomo/momo-contract';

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
    offline: '连接中断，语音已停止。请核对会话记录。',
    notice: (receiver: string) => `转写文字自动发给${receiver}，可能收录旁人的话。`,
    outsideNotice: (transcriber: string, receiver: string) =>
      `录音会发给${transcriber}转成文字，Momo 不保存录音。转写文字自动发给${receiver}，可能收录旁人的话。`,
    verifiedNotice: (receiver: string) => `已启用本机声纹验证，转写文字自动发给${receiver}。交叠说话仍可能混入旁人。`,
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
    offline: 'Connection lost. Voice stopped. Check your chat history.',
    notice: (receiver: string) => `Transcripts go to ${receiver} automatically. Nearby voices may be picked up.`,
    outsideNotice: (transcriber: string, receiver: string) =>
      `Your recordings go to ${transcriber} to be transcribed. Momo does not keep them. Transcripts go to ${receiver} automatically. Nearby voices may be picked up.`,
    verifiedNotice: (receiver: string) =>
      `Local speaker verification is on. Transcripts go to ${receiver}; overlapping speech may still be mixed in.`,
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
    'zh-CN': {
      unavailable: '语音输入现在用不了',
      notice: (receiver: string) => `录音只在 Momo 服务器上转写。转写文字自动发给${receiver}，可能收录旁人的话。`
    },
    en: {
      unavailable: 'Voice input is not available right now',
      notice: (receiver: string) =>
        `Only Momo’s servers transcribe the audio. Transcripts go to ${receiver} automatically. Nearby voices may be picked up.`
    }
  }
};
const copy = forBuild(voiceWording);
export const callSigns = (language: UiLanguage) => ({ calling: copy[language].calling, muted: copy[language].muted });

type Status = 'verifying' | 'starting' | 'recording' | 'calling' | 'transcribing' | 'sending' | 'muted';
type Problem =
  | CaptureProblem
  | 'empty'
  | 'failed'
  | 'timeout'
  | 'overflow'
  | 'offline'
  | 'speakerFailure'
  | 'speakerTimeout'
  | 'speakerRequired'
  | 'speakerRejected'
  | 'speakerAmbiguous';
type VoiceMode = 'call' | 'record';
export type StopVoice = (reason?: 'offline') => void;
export type VoiceSubmit = (text: string, recording: Blob, signal: AbortSignal) => Promise<void>;
export async function localSpeakerEmbedding(samples: Float32Array, model: SpeakerModel, signal: AbortSignal) {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) throw new Error('Local verification only');
  signal.throwIfAborted();
  const result = await fetch(`${chatApi}/speaker-embedding`, {
    method: 'POST',
    cache: 'no-store',
    mode: 'same-origin',
    redirect: 'error',
    headers: { 'X-Momo': 'chat', 'Content-Type': 'application/octet-stream' },
    body: new Float32Array(samples),
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)])
  });
  if (result.status === 504) throw new DOMException('', 'TimeoutError');
  if (!result.ok) throw new Error();
  const { embedding, model: used } = await result.json();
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

async function transcribe(samples: Float32Array, signal: AbortSignal) {
  if (!samples.length) return '';
  const result = await fetch(`${chatApi}/transcribe`, {
    method: 'POST',
    cache: 'no-store',
    mode: 'same-origin',
    redirect: 'error',
    headers: { 'X-Momo': 'chat', 'Content-Type': 'application/octet-stream' },
    body: new Float32Array(samples),
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)])
  });
  if (result.status === 504) throw new DOMException('', 'TimeoutError');
  if (!result.ok) throw new Error();
  const { text } = await result.json();
  if (typeof text !== 'string') throw new Error();
  return text.trim();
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
  description,
  disabled,
  hangup,
  onClick,
  children
}: {
  label: string;
  title?: string;
  description?: string;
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
      aria-describedby={description}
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
  onMutedChange,
  available,
  visible,
  receiver,
  transcriber,
  noticeId,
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
  onMutedChange?: (muted: boolean) => void;
  available: boolean;
  visible: boolean;
  receiver: string;
  // The outside service that gets the recordings. Absent when Momo's own service transcribes them.
  transcriber?: ExternalService;
  noticeId: string;
  speaker?: SpeakerVerifier;
  speakerEnabled: boolean;
  onSpeakerChanged?: () => void;
  speakerModel?: SpeakerModel;
  playing: boolean;
}) {
  const text = copy[language];
  const [mode, setMode] = useState<VoiceMode>();
  const [status, setStatus] = useState<Status>();
  const [problem, setProblem] = useState<Problem>();
  const current = useRef<{
    controller: AbortController;
    mode: VoiceMode;
    finish?: () => void;
    verified?: SpeakerVerifier;
    model?: SpeakerModel;
  } | null>(null);
  const playback = useRef({ active: false, lastEnd: -Infinity });
  useLayoutEffect(() => {
    if (playback.current.active && !playing) playback.current.lastEnd = performance.now();
    playback.current.active = playing;
  }, [playing]);
  const actions = useRef({ submit, onActiveChange, onCallChange, onSpeakerChanged });
  useLayoutEffect(() => {
    actions.current = { submit, onActiveChange, onCallChange, onSpeakerChanged };
  });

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

  function stop(problem?: Problem) {
    release();
    setMode(undefined);
    setStatus(undefined);
    setProblem(problem);
  }

  useLayoutEffect(() => {
    const active = current.current;
    if (!active) return;
    // Ordinary calls can remain in the background. A verified call belongs to this screen and model.
    if (!available || (!visible && (active.mode === 'record' || active.verified))) return stop();
    if (active.mode !== 'call') return;
    if (active.verified && (active.model !== speakerModel || active.verified !== speaker || !speaker?.enrolled))
      return stop('speakerFailure');
    if (!!active.verified !== speakerEnabled) stop();
  }, [available, visible, speakerEnabled, speaker, speakerModel, speaker?.enrolled]);

  useLayoutEffect(() => {
    const cancelActive: StopVoice = reason => {
      if (current.current) stop(reason);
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
    const verified = nextMode === 'call' && speakerEnabled ? speaker : undefined;
    current.current = { controller, mode: nextMode, verified, model: speakerModel };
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
    function segment(samples: Float32Array) {
      if (signal.aborted) return;
      pending++;
      setStatus(verified ? 'verifying' : 'transcribing');
      const result = (async () => {
        if (verified) {
          if (!speakerModel || !verified.enrolled || !verified.enabled || verified.embeddingModel !== speakerModel) {
            fail('speakerFailure');
            return '';
          }
          const audio = playback.current;
          // Exclude segments overlapping Momo's own audio, including the detector's end-of-speech delay.
          if (
            !usableSpeakerAudio(samples, false) ||
            audio.active ||
            performance.now() - audio.lastEnd < samples.length / 16 + 864
          ) {
            setProblem('speakerAmbiguous');
            return '';
          }
          const revision = verified.identityRevision;
          try {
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
              return '';
            }
            setProblem(undefined);
            setStatus('transcribing');
          } catch (error) {
            fail(error instanceof DOMException && error.name === 'TimeoutError' ? 'speakerTimeout' : 'speakerFailure');
            return '';
          }
        }
        signal.throwIfAborted();
        const value = await transcribe(samples, signal);
        if (value.length > 2000) fail('overflow');
        return value;
      })().catch(error => {
        fail(error?.name === 'TimeoutError' ? 'timeout' : 'failed');
        return '';
      });
      queue = queue
        .then(async () => {
          const value = await result;
          if (signal.aborted) return;
          if (value) {
            if (manual) setStatus('sending');
            await actions.current.submit(value, wav(samples), signal);
          }
          if (signal.aborted) return;
          pending--;
          if (manual) stop(value ? undefined : 'empty');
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
  useLayoutEffect(() => {
    onMutedChange?.(muted);
    return () => onMutedChange?.(false);
  }, [muted, onMutedChange]);
  const working = status === 'transcribing' || status === 'sending';
  const entry = { disabled: !available, title: available ? undefined : text.unavailable, description: noticeId };
  const callEntry = {
    ...entry,
    disabled: !available || (speakerEnabled && (!speakerModel || !speaker?.enrolled)),
    title: !available ? text.unavailable : speakerEnabled && !speaker?.enrolled ? text.speakerRequired : undefined
  };

  return (
    <>
      {!mode ? (
        <div className="voice-buttons">
          <VoiceControl label={text.call} {...callEntry} onClick={() => void start('call')}>
            <Phone size={18} />
          </VoiceControl>
          <VoiceControl label={text.record} {...entry} onClick={() => void start('record')}>
            <Mic size={18} />
          </VoiceControl>
        </div>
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
              {status !== 'sending' && (
                <VoiceControl label={text.cancel} onClick={() => stop()}>
                  <X size={18} />
                </VoiceControl>
              )}
              <VoiceControl label={text.finish} disabled={working || status === 'starting'} onClick={finish}>
                {working ? <LoaderCircle size={18} className="chat-spinner" /> : <Mic size={18} />}
              </VoiceControl>
            </>
          )}
          <span role="status">{status && text[status]}</span>
        </div>
      )}
      {problem && (
        <span className="voice-error" role="alert">
          {text[problem]}
        </span>
      )}
      <span id={noticeId} className="voice-notice" hidden={!available}>
        {available
          ? speakerEnabled && speaker?.enrolled
            ? text.verifiedNotice(receiver)
            : transcriber
              ? text.outsideNotice(serviceNames[language][transcriber] ?? serviceNames[language].external, receiver)
              : text.notice(receiver)
          : text.unavailable}
      </span>
    </>
  );
}
