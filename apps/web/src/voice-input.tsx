import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Mic, MicOff, Phone, PhoneOff, X } from 'lucide-react';
import { chatApi } from './chat-api';
import type { UiLanguage } from './i18n';
import type { ModelOption } from '@meetmomo/momo-contract';
import type { Activity, CaptureProblem } from './voice-detector';

const copy = {
  'zh-CN': {
    open: '语音输入',
    close: '关闭语音输入',
    mode: '语音模式',
    manual: '逐条发送',
    automatic: '连续聊天',
    hold: '按住说话',
    release: '松开结束',
    tap: '点按录音',
    finish: '完成',
    cancel: '取消',
    connect: '接通',
    hangup: '挂断',
    mute: '静音',
    unmute: '取消静音',
    review: '本机转写后可修改，确认后手动发送。',
    notice: '持续使用麦克风，说完自动发送文字。可能收录旁人说话，私密内容建议逐条发送。',
    external: '转写文字会发给外部模型',
    local: '接收文字的本机模型',
    auto: '自动发送文字',
    starting: '正在开启麦克风，请允许访问',
    listening: '收音中',
    candidate: '检测到声音',
    speaking: '正在听你说',
    working: '本机转写中…',
    muted: '已静音',
    empty: '没听清，请再说一次。',
    offline: '连接中断，语音已停止。请核对会话记录。',
    permission: '麦克风不可用，请检查设备和权限。',
    unsupported: '浏览器不支持本机录音。',
    detector: '人声检测器不可用，请检查浏览器和本机资源。',
    duration: '每段最多 90 秒，请分段重录。',
    failed: '本机转写失败，请检查模型和服务。',
    timeout: '本机转写超时，请重录。',
    overflow: '超过 2000 个字符，原草稿已保留。'
  },
  en: {
    open: 'Voice input',
    close: 'Close voice input',
    mode: 'Voice mode',
    manual: 'Review first',
    automatic: 'Continuous chat',
    hold: 'Hold to talk',
    release: 'Release to finish',
    tap: 'Tap to record',
    finish: 'Done',
    cancel: 'Cancel',
    connect: 'Connect',
    hangup: 'Hang up',
    mute: 'Mute',
    unmute: 'Unmute',
    review: 'Transcribe on this device, edit, then send manually.',
    notice:
      'The microphone stays on and sends text automatically after each pause. Others may be heard. Choose Review first for privacy.',
    external: 'Text will go to the external model',
    local: 'Local model receiving text',
    auto: 'Sending text automatically',
    starting: 'Opening microphone. Allow access to continue.',
    listening: 'Mic on',
    candidate: 'Sound detected',
    speaking: 'Listening',
    working: 'Transcribing locally…',
    muted: 'Muted',
    empty: 'No words detected. Please try again.',
    offline: 'Connection lost. Voice stopped. Check your chat history.',
    permission: 'Check your microphone and its permissions.',
    unsupported: 'This browser does not support recording.',
    detector: 'Speech detection is unavailable. Check your browser and local assets.',
    duration: 'Record in sections of up to 90 seconds.',
    failed: 'Local transcription failed. Check the model and service.',
    timeout: 'Local transcription timed out. Please try again.',
    overflow: 'The result exceeds 2,000 characters. Your draft is unchanged.'
  }
} as const;

type Status = Activity | 'starting' | 'working' | 'muted';
type Problem = CaptureProblem | 'empty' | 'failed' | 'timeout' | 'overflow' | 'offline';
export type StopVoice = (reason?: 'offline') => void;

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

export function VoiceInput({
  model,
  language,
  append,
  submit,
  cancel
}: {
  model: ModelOption;
  language: UiLanguage;
  append: (text: string) => boolean;
  submit: (text: string, recording: AbortSignal) => Promise<void>;
  cancel: RefObject<StopVoice>;
}) {
  const text = copy[language];
  const [mode, setMode] = useState<'manual' | 'automatic'>();
  const manual = mode === 'manual';
  const [status, setStatus] = useState<Status>();
  const [problem, setProblem] = useState<Problem>();
  const [pending, setPending] = useState(0);
  const [holding, setHolding] = useState(false);
  const held = useRef<number | 'key' | null>(null);
  const muted = useRef(false);
  const current = useRef<{ controller: AbortController; finish?: () => void } | null>(null);
  const actions = useRef({ append, submit });
  useLayoutEffect(() => {
    actions.current = { append, submit };
  });
  function stop(reason?: Problem, mute = false) {
    current.current?.controller.abort();
    current.current = null;
    held.current = null;
    muted.current = mute;
    setStatus(mute ? 'muted' : undefined);
    setProblem(reason);
    setPending(0);
  }
  useLayoutEffect(() => {
    function cancelActive(reason?: 'offline') {
      if (current.current || muted.current) stop(reason);
    }
    cancel.current = cancelActive;
    const offline = () => cancelActive('offline');
    const leave = () => cancelActive();
    window.addEventListener('offline', offline);
    window.addEventListener('pagehide', leave);
    return () => {
      cancel.current = () => {};
      window.removeEventListener('offline', offline);
      window.removeEventListener('pagehide', leave);
      current.current?.controller.abort();
      current.current = null;
    };
  }, [cancel]);
  async function start() {
    if (current.current) return;
    muted.current = false;
    setHolding(held.current !== null);
    const controller = new AbortController();
    current.current = { controller };
    const { signal } = controller;
    setStatus('starting');
    setProblem(undefined);
    const fail = (problem: Problem) => {
      if (!signal.aborted) stop(problem);
    };
    // ASR may finish out of order. Only submissions wait for earlier acknowledgements,
    // never for generated replies. Aborting this run invalidates every queued callback.
    let queue = Promise.resolve();
    function segment(samples: Float32Array) {
      if (signal.aborted) return;
      setPending(n => n + 1);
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
            if (manual) stop('empty');
            else setProblem('empty');
          } else if (manual) stop(actions.current.append(value) ? undefined : 'overflow');
          else {
            setProblem(undefined);
            await actions.current.submit(value, signal);
          }
          if (!signal.aborted) setPending(n => n - 1);
        })
        .catch(() => fail('offline'));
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
    held.current = null;
    const done = current.current?.finish;
    if (!done) return stop();
    setStatus('working');
    done();
  }
  if (!mode)
    return (
      <button
        type="button"
        className="guide-toggle"
        onClick={() => setMode('manual')}
        aria-label={text.open}
        title={text.open}
      >
        <Mic size={17} />
      </button>
    );
  return (
    <section className="voice-input" aria-label={text.open}>
      <div className="voice-actions">
        <select
          aria-label={text.mode}
          value={mode}
          onChange={e => {
            stop();
            setMode(e.target.value === 'manual' ? 'manual' : 'automatic');
          }}
        >
          <option value="manual">{text.manual}</option>
          <option value="automatic">{text.automatic}</option>
        </select>
        <button
          type="button"
          aria-label={text.close}
          title={text.close}
          onClick={() => {
            stop();
            setMode(undefined);
          }}
        >
          <X size={17} />
        </button>
      </div>
      {manual ? (
        !status && <p>{text.review}</p>
      ) : (
        <p>
          {status ? text.auto : text.notice} · {model.provider === 'openai' ? text.external + ' OpenAI' : text.local} ·{' '}
          {model.model}
        </p>
      )}
      <div className="voice-actions">
        {manual ? (
          <>
            <button
              type="button"
              className="voice-hold"
              hidden={!!status && (!holding || status === 'working')}
              onPointerDown={e => {
                if (!e.isPrimary || e.button !== 0 || status) return;
                held.current = e.pointerId;
                e.currentTarget.setPointerCapture(e.pointerId);
                void start();
              }}
              onPointerUp={e => {
                if (held.current === e.pointerId) finish();
              }}
              onLostPointerCapture={e => {
                if (held.current === e.pointerId) stop();
              }}
              onBlur={() => {
                if (held.current === 'key') stop();
              }}
              onContextMenu={e => e.preventDefault()}
              onKeyDown={e => {
                if (!status && !e.repeat && (e.key === ' ' || e.key === 'Enter')) {
                  held.current = 'key';
                  e.preventDefault();
                  void start();
                }
              }}
              onKeyUp={e => {
                if (held.current === 'key' && (e.key === ' ' || e.key === 'Enter')) finish();
              }}
            >
              <Mic size={16} />
              {status ? text.release : text.hold}
            </button>
            {!status && (
              <button type="button" onClick={start}>
                {text.tap}
              </button>
            )}
            {status && !holding && status !== 'working' && status !== 'starting' && (
              <button type="button" onClick={finish}>
                {text.finish}
              </button>
            )}
            {status && (
              <button type="button" onClick={() => stop()}>
                {text.cancel}
              </button>
            )}
          </>
        ) : !status ? (
          <button type="button" onClick={start}>
            <Phone size={16} />
            {text.connect}
          </button>
        ) : (
          <>
            {status === 'muted' ? (
              <button type="button" onClick={start}>
                <Mic size={16} />
                {text.unmute}
              </button>
            ) : (
              <button type="button" onClick={() => stop(undefined, true)}>
                <MicOff size={16} />
                {text.mute}
              </button>
            )}
            <button className="voice-hangup" type="button" onClick={() => stop()}>
              <PhoneOff size={16} />
              {text.hangup}
            </button>
          </>
        )}
      </div>
      {status && (
        <p role="status">
          {text[status]}
          {!manual && pending > 0 ? ' · ' + text.working : ''}
        </p>
      )}
      {problem && <p role="alert">{text[problem]}</p>}
    </section>
  );
}
