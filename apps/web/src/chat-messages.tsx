import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, Check, CircleStop, Copy, LoaderCircle, Pause, Play, Volume2, X } from 'lucide-react';
import type { History, PendingTurn, Reply } from '@meetmomo/momo-contract';
import { uiText, type UiLanguage } from './i18n';

export function MessageLog({
  history,
  sending,
  language,
  children
}: {
  history?: History;
  sending: boolean;
  language: UiLanguage;
  children: ReactNode;
}) {
  const log = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [jump, setJump] = useState<'latest' | 'newMessages'>();

  function goToLatest() {
    const el = log.current!;
    el.scrollTop = el.scrollHeight;
    following.current = true;
    setJump(undefined);
  }

  function trackPosition() {
    const el = log.current!;
    following.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 32;
    if (following.current) setJump(undefined);
    else setJump(current => current ?? 'latest');
  }

  // Follow the end when the composer grows or the guide changes the available space.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      if (following.current) goToLatest();
      else trackPosition();
    });
    observer.observe(log.current!);
    return () => observer.disconnect();
  }, []);

  const replies = history?.replies.length ?? 0;
  const total = replies + (history?.pending.length ?? 0);
  const previous = useRef({ replies, total });
  useLayoutEffect(() => {
    if (sending || history?.dataVersion === undefined) goToLatest();
  }, [sending, history?.dataVersion]);
  useLayoutEffect(() => {
    if (following.current) goToLatest();
    else if (replies > previous.current.replies || total > previous.current.total) setJump('newMessages');
    else trackPosition();
    previous.current = { replies, total };
  }, [replies, total]);

  return (
    <div className="message-area">
      <div
        ref={log}
        className="messages"
        role="log"
        aria-label={uiText(language, 'chat')}
        aria-live="polite"
        tabIndex={0}
        onScroll={trackPosition}
      >
        {children}
      </div>
      {jump && (
        <button type="button" className="jump-latest" onClick={goToLatest}>
          <ArrowDown size={16} />
          {uiText(language, jump)}
        </button>
      )}
    </div>
  );
}

export const ReplyMessage = memo(function ReplyMessage({
  item,
  language,
  playing,
  read,
  recordingUrl
}: {
  item: Reply;
  language: UiLanguage;
  playing: boolean;
  read?: () => void;
  recordingUrl?: string;
}) {
  const [result, setResult] = useState<'copied' | 'copyFailed'>();
  const [recordingDuration, setRecordingDuration] = useState(0);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(undefined), 2200);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(item.reply);
      setResult('copied');
    } catch {
      setResult('copyFailed');
    }
  }

  const label = uiText(language, 'copyReply');
  return (
    <article data-reply-id={item.reply_id} data-reply-kind={item.kind}>
      {recordingUrl ? (
        <div className="mine voice-message">
          <VoicePlayback src={recordingUrl} transcript={item.input} onDurationChange={setRecordingDuration} />
        </div>
      ) : (
        <p className="mine">{item.input}</p>
      )}
      <div className="reply-row">
        <AnimatedReply text={item.reply} duration={recordingDuration} />
        <button
          type="button"
          className="copy-reply"
          aria-label={label}
          title={label}
          onClick={copy}
          data-result={result}
        >
          {result === 'copied' ? <Check size={16} /> : <Copy size={16} />}
          <span role="status">{result && uiText(language, result)}</span>
        </button>
      </div>
      {read && (
        <button type="button" onClick={read}>
          {playing ? <CircleStop size={16} /> : <Volume2 size={16} />}
          {uiText(language, playing ? 'stopReading' : 'readReply')}
        </button>
      )}
    </article>
  );
});

function AnimatedReply({ text, duration }: { text: string; duration: number }) {
  const [visible, setVisible] = useState(text);

  useEffect(() => {
    const characters = Array.from(text);
    if (!duration || !Number.isFinite(duration) || !characters.length) {
      setVisible(text);
      return;
    }
    let frame = 0;
    const startedAt = performance.now();
    const animate = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / (duration * 1000));
      const count = Math.floor(progress * characters.length);
      setVisible(characters.slice(0, count).join(''));
      if (progress < 1) frame = requestAnimationFrame(animate);
      else setVisible(text);
    };
    setVisible('');
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [duration, text]);

  return <p aria-label={text}>{visible}</p>;
}

function VoicePlayback({
  src,
  transcript,
  onDurationChange
}: {
  src: string;
  transcript: string;
  onDurationChange: (duration: number) => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const percent = duration ? Math.min(100, (position / duration) * 100) : 0;

  const format = (value: number) => {
    const seconds = Math.floor(value);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  };
  async function toggle() {
    if (!audio.current) return;
    if (audio.current.paused) {
      setPosition(audio.current.currentTime);
      try {
        await audio.current.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    } else {
      audio.current.pause();
      setPlaying(false);
    }
  }
  function seek(value: number) {
    if (!audio.current || !duration) return;
    audio.current.currentTime = (value / 100) * duration;
    setPosition(audio.current.currentTime);
  }
  return (
    <>
      <div className="voice-player">
        <button
          type="button"
          className="voice-play"
          aria-label={playing ? '暂停录音' : '回听我的录音'}
          onClick={() => void toggle()}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <div className="voice-player-main">
          <span>我的录音</span>
          <input
            type="range"
            min="0"
            max="100"
            step="0.1"
            value={percent}
            aria-label="录音进度"
            onChange={event => seek(Number(event.target.value))}
          />
        </div>
        <time>
          {format(position)} / {format(duration)}
        </time>
        <audio
          ref={audio}
          preload="metadata"
          src={src}
          onLoadedMetadata={event => {
            const nextDuration = event.currentTarget.duration;
            const validDuration = Number.isFinite(nextDuration) && nextDuration > 0 ? nextDuration : 0;
            setDuration(validDuration);
            onDurationChange(validDuration);
          }}
          onTimeUpdate={event => setPosition(event.currentTarget.currentTime)}
          onEnded={event => {
            event.currentTarget.currentTime = 0;
            setPlaying(false);
            setPosition(0);
          }}
        />
      </div>
      <span className="voice-transcript">识别文字：{transcript}</span>
    </>
  );
}

export function PendingMessage({
  item,
  language,
  local,
  resume,
  cancel
}: {
  item: PendingTurn;
  language: UiLanguage;
  local: boolean;
  resume: (id: string) => Promise<void>;
  cancel: (id: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const paused = item.state === 'paused';
  const state = local ? (paused ? 'paused' : 'processing') : paused ? 'paidPaused' : 'handling';
  async function act(action: typeof cancel) {
    setBusy(true);
    try {
      await action(item.client_message_id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article>
      <p className="mine">{item.input}</p>
      <div className="turn-progress">
        <span role="status">
          {paused ? <Pause size={15} /> : <LoaderCircle size={16} className="chat-spinner" />}
          {uiText(language, state)}
        </span>
        {!local && paused && (
          <button type="button" disabled={busy} onClick={() => act(resume)}>
            {uiText(language, 'retryGenerate')}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => act(cancel)}>
          <X size={16} />
          {uiText(language, 'stop')}
        </button>
      </div>
    </article>
  );
}
