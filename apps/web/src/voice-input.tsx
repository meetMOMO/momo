import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { LoaderCircle, Mic, Phone, PhoneOff } from 'lucide-react';
import { chatApi } from './chat-api';
import type { UiLanguage } from './i18n';
import type { Activity, CaptureProblem } from './voice-detector';

const copy = {
  'zh-CN': {
    call: '连续对话',
    record: '录音',
    finish: '结束录音',
    hangup: '挂断',
    recording: '录音中',
    calling: '通话中',
    transcribing: '识别中',
    permission: '麦克风不可用',
    unsupported: '浏览器不支持录音',
    detector: '语音检测不可用',
    unavailable: '本机语音输入未启用',
    duration: '录音超过 90 秒',
    empty: '没有听清',
    failed: '语音识别失败',
    timeout: '语音识别超时',
    overflow: '识别文字超过 2000 字'
  },
  en: {
    call: 'Continuous conversation',
    record: 'Record',
    finish: 'Finish recording',
    hangup: 'Hang up',
    recording: 'Recording',
    calling: 'Call active',
    transcribing: 'Transcribing',
    permission: 'Microphone unavailable',
    unsupported: 'Recording is not supported',
    detector: 'Speech detection unavailable',
    unavailable: 'Local voice input is not enabled',
    duration: 'Recording is longer than 90 seconds',
    empty: 'No speech detected',
    failed: 'Transcription failed',
    timeout: 'Transcription timed out',
    overflow: 'The transcription is longer than 2,000 characters'
  }
} as const;

type Status = Activity | 'starting' | 'working' | 'calling';
type Problem = CaptureProblem | 'empty' | 'failed' | 'timeout' | 'overflow';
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

export function VoiceInput({
  language,
  submit,
  cancel,
  onActiveChange,
  onCallChange,
  available = true
}: {
  language: UiLanguage;
  submit: VoiceSubmit;
  cancel: RefObject<StopVoice>;
  onActiveChange: (active: boolean) => void;
  onCallChange: (active: boolean) => void;
  available?: boolean;
}) {
  const text = copy[language];
  const [mode, setMode] = useState<VoiceMode>();
  const [status, setStatus] = useState<Status>();
  const [problem, setProblem] = useState<Problem>();
  const current = useRef<{ controller: AbortController; mode: VoiceMode; finish?: () => void } | null>(null);
  const actions = useRef({ submit, onActiveChange, onCallChange });
  useLayoutEffect(() => {
    actions.current = { submit, onActiveChange, onCallChange };
  });

  function stop(problem?: Problem) {
    const active = current.current;
    current.current = null;
    if (active) {
      active.controller.abort();
      actions.current.onActiveChange(false);
      if (active.mode === 'call') actions.current.onCallChange(false);
    }
    setMode(undefined);
    setStatus(undefined);
    setProblem(problem);
  }

  useLayoutEffect(() => {
    const cancelActive = (reason?: 'offline') => stop(reason === 'offline' ? 'failed' : undefined);
    const offline = () => cancelActive('offline');
    const leave = () => cancelActive();
    cancel.current = cancelActive;
    window.addEventListener('offline', offline);
    window.addEventListener('pagehide', leave);
    return () => {
      cancel.current = () => {};
      window.removeEventListener('offline', offline);
      window.removeEventListener('pagehide', leave);
      const active = current.current;
      current.current = null;
      if (active) {
        active.controller.abort();
        actions.current.onActiveChange(false);
        if (active.mode === 'call') actions.current.onCallChange(false);
      }
    };
  }, [cancel]);

  async function start(nextMode: VoiceMode) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = { controller, mode: nextMode };
    actions.current.onActiveChange(true);
    if (nextMode === 'call') actions.current.onCallChange(true);
    const { signal } = controller;
    const manual = nextMode === 'record';
    setMode(nextMode);
    setStatus('starting');
    setProblem(undefined);
    const fail = (nextProblem: Problem) => {
      if (!signal.aborted) stop(nextProblem);
    };
    let queue = Promise.resolve();
    function segment(samples: Float32Array) {
      if (signal.aborted) return;
      setStatus('working');
      const result = transcribe(samples, signal)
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
          if (!value) {
            fail('empty');
            return;
          }
          try {
            await actions.current.submit(value, wav(samples), signal);
            if (manual && !signal.aborted) stop();
            else if (!signal.aborted) setStatus('calling');
          } catch {
            fail('failed');
          }
        })
        .catch(() => fail('failed'));
    }
    try {
      const { capture } = await import('./voice-detector');
      if (signal.aborted) return;
      const finish = await capture(
        signal,
        manual,
        activity => {
          if (!signal.aborted) setStatus(previous => (previous === 'working' ? previous : activity));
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
    const done = current.current?.finish;
    if (!done) return stop();
    setStatus('working');
    done();
  }

  const problemText = problem ? text[problem] : undefined;
  if (!mode)
    return (
      <div className="voice-buttons" aria-label={text.record}>
        <button
          type="button"
          className="voice-icon"
          aria-label={text.call}
          title={available ? text.call : text.unavailable}
          onClick={() => void start('call')}
        >
          <Phone size={18} />
        </button>
        <button
          type="button"
          className="voice-icon"
          aria-label={text.record}
          title={available ? text.record : text.unavailable}
          onClick={() => void start('record')}
        >
          <Mic size={18} />
        </button>
        {problemText && <span role="alert">{problemText}</span>}
      </div>
    );

  return (
    <div className="voice-input" aria-label={mode === 'call' ? text.call : text.record}>
      <button
        type="button"
        className={`voice-icon ${mode === 'call' ? 'voice-hangup' : ''}`}
        aria-label={mode === 'call' ? text.hangup : text.finish}
        title={mode === 'call' ? text.hangup : text.finish}
        disabled={status === 'working'}
        onClick={() => (mode === 'call' ? stop() : finish())}
      >
        {status === 'working' ? (
          <LoaderCircle size={18} className="chat-spinner" />
        ) : mode === 'call' ? (
          <PhoneOff size={18} />
        ) : (
          <Mic size={18} />
        )}
      </button>
      <span role="status">
        {status === 'working' ? text.transcribing : mode === 'call' ? text.calling : text.recording}
      </span>
      {problemText && <span role="alert">{problemText}</span>}
    </div>
  );
}
