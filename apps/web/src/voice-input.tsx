import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { LoaderCircle, Mic, MicOff, Phone, PhoneOff, X } from 'lucide-react';
import { chatApi } from './chat-api';
import type { UiLanguage } from './i18n';
import type { CaptureProblem } from './voice-detector';
import type { SpeakerVerifier } from './speaker-verification';

const copy = {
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
    speakerRequired: 'Record three local voice samples before starting a call',
    speakerRejected: 'This voice did not pass local speaker verification and was discarded. Please try again',
    speakerAmbiguous:
      'The speaker could not be identified, so this segment was discarded. Please speak alone and try again'
  }
} as const;

type Status = 'starting' | 'recording' | 'calling' | 'transcribing' | 'sending' | 'muted';
type Problem =
  | CaptureProblem
  | 'empty'
  | 'failed'
  | 'timeout'
  | 'overflow'
  | 'offline'
  | 'speakerRequired'
  | 'speakerRejected'
  | 'speakerAmbiguous';
type VoiceMode = 'call' | 'record';
export type StopVoice = (reason?: 'offline') => void;
export type VoiceSubmit = (text: string, recording: Blob, signal: AbortSignal) => Promise<void>;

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
  available,
  visible,
  receiver,
  noticeId,
  speaker,
  speakerEnabled,
  onSpeakerChanged
}: {
  language: UiLanguage;
  submit: VoiceSubmit;
  cancel: RefObject<StopVoice>;
  onActiveChange: (active: boolean) => void;
  onCallChange: (active: boolean) => void;
  available: boolean;
  visible: boolean;
  receiver: string;
  noticeId: string;
  speaker?: SpeakerVerifier;
  speakerEnabled: boolean;
  onSpeakerChanged?: () => void;
}) {
  const text = copy[language];
  const [mode, setMode] = useState<VoiceMode>();
  const [status, setStatus] = useState<Status>();
  const [problem, setProblem] = useState<Problem>();
  const current = useRef<{ controller: AbortController; mode: VoiceMode; finish?: () => void } | null>(null);
  const previousSpeakerEnabled = useRef(speakerEnabled);
  const speakerActions = useRef({ speaker, enabled: speakerEnabled, onChanged: onSpeakerChanged });
  useLayoutEffect(() => {
    speakerActions.current = { speaker, enabled: speakerEnabled, onChanged: onSpeakerChanged };
  }, [speaker, speakerEnabled, onSpeakerChanged]);
  const actions = useRef({ submit, onActiveChange, onCallChange });
  useLayoutEffect(() => {
    actions.current = { submit, onActiveChange, onCallChange };
  });

  function release() {
    const active = current.current;
    current.current = null;
    if (active) {
      active.controller.abort();
      actions.current.onActiveChange(false);
      if (active.mode === 'call') actions.current.onCallChange(false);
      if (active.mode === 'call' && speakerActions.current.enabled) {
        speakerActions.current.speaker?.clearEnrollment();
        speakerActions.current.onChanged?.();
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
    const speakerWasDisabled = previousSpeakerEnabled.current && !speakerEnabled;
    previousSpeakerEnabled.current = speakerEnabled;
    if (
      current.current &&
      (!available ||
        (!visible && current.current.mode === 'record') ||
        (speakerWasDisabled && current.current.mode === 'call'))
    )
      stop();
  }, [available, visible, speakerEnabled, speaker]);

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
    if (nextMode === 'call' && speakerEnabled && (!speaker || !speaker.enrolled)) {
      setProblem('speakerRequired');
      return;
    }
    const previous = current.current;
    if (previous && !previous.controller.signal.aborted) return;
    const controller = new AbortController();
    current.current = { controller, mode: nextMode };
    if (!previous) {
      actions.current.onActiveChange(true);
      if (nextMode === 'call') actions.current.onCallChange(true);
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
      setStatus('transcribing');
      const decision = manual || !speakerEnabled ? { kind: 'self' as const } : speaker?.identify(samples);
      const accepted = decision?.kind === 'self';
      if (!accepted) setProblem(decision?.kind === 'ambiguous' ? 'speakerAmbiguous' : 'speakerRejected');
      if (!accepted && decision && decision.kind !== 'invalid') speakerActions.current.onChanged?.();
      const result = accepted ? transcribe(samples, signal) : Promise.resolve('');
      result
        .then(value => {
          if (value.length > 2000) fail('overflow');
          return value;
        })
        .catch(error => {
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
  const working = status === 'transcribing' || status === 'sending';
  const entry = { disabled: !available, title: available ? undefined : text.unavailable, description: noticeId };
  const callEntry = {
    ...entry,
    disabled: !available || (speakerEnabled && !speaker?.enrolled),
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
            : text.notice(receiver)
          : text.unavailable}
      </span>
    </>
  );
}
