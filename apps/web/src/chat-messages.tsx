import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkCheck,
  Check,
  CircleStop,
  Copy,
  LoaderCircle,
  Pause,
  Play,
  Volume2,
  X
} from 'lucide-react';
import type { History, PendingTurn, Reply } from '@meetmomo/momo-contract';
import { memoryCopy, phoneParts } from '@meetmomo/momo-wording';
import { FeedbackControl } from './feedback';
import { uiText, type UiLanguage } from './i18n';
import { notify } from './overlays';

export function MessageLog({
  history,
  settled,
  readingEarlier,
  showEarlier,
  sending,
  language,
  small = false,
  children
}: {
  history?: History;
  // What was said before is on the page. Whatever is added from here on is new.
  settled: boolean;
  readingEarlier: boolean;
  showEarlier: () => void;
  // On the pet's card a call for help can be taller than the log. It is read from its first word.
  small?: boolean;
  sending: boolean;
  language: UiLanguage;
  children: ReactNode;
}) {
  const log = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [jump, setJump] = useState<'latest' | 'newMessages'>();

  function restingPlace() {
    const el = log.current!;
    const end = el.scrollHeight - el.clientHeight;
    const notice =
      small && el.querySelector('article:last-of-type[data-reply-kind]:not([data-reply-kind="normal"]) .reply-row');
    if (!notice) return end;
    return Math.min(end, el.scrollTop + notice.getBoundingClientRect().top - el.getBoundingClientRect().top);
  }
  function goToLatest() {
    const el = log.current!;
    el.scrollTop = restingPlace();
    following.current = true;
    setJump(undefined);
  }

  function trackPosition() {
    const el = log.current!;
    following.current = restingPlace() - el.scrollTop <= 32;
    if (following.current) setJump(undefined);
    else setJump(current => current ?? 'latest');
  }

  // Follow both viewport changes and new lines appearing during narration.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      if (following.current) goToLatest();
      else trackPosition();
    });
    observer.observe(log.current!);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);

  // How far down the first message stands.
  const topOf = (id?: string) => {
    const article = id && content.current!.querySelector(`[data-reply-id="${CSS.escape(id)}"]`);
    return article ? article.getBoundingClientRect().top - content.current!.getBoundingClientRect().top : 0;
  };
  const first = history?.replies[0]?.reply_id;
  const last = history?.replies.at(-1)?.reply_id;
  const replies = history?.replies.length ?? 0;
  const total = replies + (history?.pending.length ?? 0);
  // A screen reader reads out what is added while the log is live. That is meant for what is said from now on, not for
  // the history. So the log is quiet for a second after the history goes in, and after older messages do, which changes
  // what comes first. In an empty conversation there is nothing to keep quiet about: its first message is a new one.
  const start = settled ? (first ?? '') : undefined;
  const [liveFrom, setLiveFrom] = useState<string>();
  const live = start !== undefined && (liveFrom === '' || liveFrom === start);
  useEffect(() => {
    if (!start) return setLiveFrom(start);
    const timer = setTimeout(() => setLiveFrom(start), 1000);
    return () => clearTimeout(timer);
  }, [start]);
  const previous = useRef({ settled, first, last, top: 0, replies, total });
  const [added, setAdded] = useState(0);
  // What was said while the log was quiet. The line below the log tells it instead, and does not keep it.
  const [missed, setMissed] = useState('');
  useEffect(() => {
    if (!missed) return;
    const timer = setTimeout(() => setMissed(''), 5000);
    return () => clearTimeout(timer);
  }, [missed]);
  useLayoutEffect(() => {
    if (sending || history?.dataVersion === undefined) goToLatest();
  }, [sending, history?.dataVersion]);
  useLayoutEffect(() => {
    const before = previous.current;
    const older =
      before.first && first !== before.first
        ? Math.max(0, history?.replies.findIndex(({ reply_id }) => reply_id === before.first) ?? 0)
        : 0;
    if (older) {
      const el = log.current!;
      // Put in above: what is being read stays where it is on the screen.
      el.scrollTop += topOf(before.first) - before.top;
      setAdded(older);
      // The button that was pressed goes once there is nothing earlier.
      if (document.activeElement === document.body) el.focus({ preventScroll: true });
    }
    if (!settled) setMissed('');
    else if (!live && before.settled && last !== before.last) {
      const seen = history!.replies.findIndex(({ reply_id }) => reply_id === before.last) + 1;
      setMissed(
        history!.replies
          .slice(seen)
          .map(({ input, reply }) => `${input} ${reply}`)
          .join(' ')
      );
      setAdded(0);
    }
    if (following.current) goToLatest();
    else if (replies - older > before.replies || total - older > before.total) setJump('newMessages');
    else trackPosition();
    previous.current = { settled, first, last, top: topOf(first), replies, total };
  }, [settled, first, replies, total]);

  return (
    <div className="message-area">
      <div
        ref={log}
        className="messages"
        role="log"
        aria-label={uiText(language, 'chat')}
        aria-live={live ? 'polite' : 'off'}
        tabIndex={0}
        onScroll={trackPosition}
      >
        <div ref={content} className={total ? undefined : 'h-full'}>
          {history?.earlier !== undefined && (
            // The line below the log tells how the reading goes.
            <button
              type="button"
              className="show-earlier"
              aria-live="off"
              aria-disabled={readingEarlier}
              onClick={showEarlier}
            >
              {readingEarlier ? <LoaderCircle size={16} className="chat-spinner" /> : <ArrowUp size={16} />}
              {uiText(language, readingEarlier ? 'readingEarlier' : 'showEarlier')}
            </button>
          )}
          {children}
        </div>
      </div>
      <p className="sr-only" role="status">
        {missed ||
          (readingEarlier
            ? uiText(language, 'readingEarlier')
            : added > 0 && uiText(language, 'earlierShown', { count: added }))}
      </p>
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
  narration,
  read,
  recordingUrl,
  expire,
  unsavedNotice,
  openNote
}: {
  item: Reply;
  language: UiLanguage;
  playing: boolean;
  narration?: HTMLAudioElement | 'pending';
  read?: () => void;
  recordingUrl?: string;
  expire?: () => void;
  // MOMO-US-114: the one message in this conversation that says a kind of information is not kept.
  unsavedNotice?: boolean;
  // MOMO-US-115: leads to what this reply says it kept.
  openNote?: (id: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(item.reply);
      setCopied(true);
      notify.done(uiText(language, 'copied'));
    } catch {
      notify.failed(uiText(language, 'copyFailed'));
    }
  }

  const label = uiText(language, 'copyReply');
  return (
    <article data-reply-id={item.reply_id} data-reply-kind={item.kind}>
      {item.asked && <p className="asked">{item.asked}</p>}
      {recordingUrl ? (
        <div className="mine voice-message">
          <VoicePlayback src={recordingUrl} transcript={item.input} language={language} />
        </div>
      ) : (
        <p className="mine">{item.input}</p>
      )}
      {unsavedNotice && (
        <div className="unsaved-notice" data-unsaved-notice lang={language}>
          {uiText(language, 'unsavedNotice')}
        </div>
      )}
      <div className="reply-row">
        {item.kind === 'normal' ? (
          <p aria-label={item.reply}>{narration ? <SpokenText text={item.reply} audio={narration} /> : item.reply}</p>
        ) : (
          // A notice may name a number to call (MOMO-US-002). It is there at once, also while it is read aloud. A label
          // would hide the link from a screen reader.
          <p>
            {phoneParts(item.reply).map(({ text, phone }, index) =>
              phone ? (
                <a key={index} href={`tel:${phone}`}>
                  {text}
                </a>
              ) : (
                text
              )
            )}
          </p>
        )}
        <button
          type="button"
          className="copy-reply"
          aria-label={label}
          title={label}
          onClick={copy}
          data-copied={copied || undefined}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </button>
      </div>
      {openNote && item.noted?.[0] && (
        <button type="button" data-open-note onClick={() => openNote(item.noted![0]!)}>
          <BookmarkCheck size={16} />
          {memoryCopy[language].notes.open}
        </button>
      )}
      {read && (
        <button type="button" onClick={read}>
          {playing ? <CircleStop size={16} /> : <Volume2 size={16} />}
          {uiText(language, playing ? 'stopReading' : 'readReply')}
        </button>
      )}
      {playing && <small className="synthetic-voice">{uiText(language, 'syntheticVoice')}</small>}
      {/* An appeal against a stop goes through the complaints panel, where somebody decides about it. */}
      {item.kind !== 'minor' && (
        <FeedbackControl
          replyId={item.reply_id}
          kind={item.kind}
          initial={item.feedback}
          language={language}
          expire={expire}
        />
      )}
    </article>
  );
});

function SpokenText({ text, audio }: { text: string; audio: HTMLAudioElement | 'pending' }) {
  const [characters] = useState(() =>
    // Firefox before 125 has no Segmenter. There an emoji may appear in parts.
    // eslint-disable-next-line no-restricted-properties
    Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(text), part => part.segment) : Array.from(text)
  );
  const [visible, setVisible] = useState(1);

  useEffect(() => {
    if (audio === 'pending' || characters.length < 2) return;
    // Estimate four Chinese or twelve English characters per second until the stream has a duration.
    const estimate = characters.reduce((seconds, char) => seconds + (/^\p{ASCII}$/u.test(char) ? 1 / 12 : 1 / 4), 0);
    let estimatedAt = 0;
    let estimatedCount = 0;
    let shown = 1;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      const { currentTime, duration } = audio;
      // The streaming WAV size field (0xffffffff) can look like hours of audio.
      let count: number;
      if (duration > 0 && duration < 3600) {
        // Spread the remaining text over the remaining audio, without jumping when duration arrives.
        const remaining = duration - estimatedAt;
        const progress = remaining > 0 ? (currentTime - estimatedAt) / remaining : 1;
        count = Math.ceil(estimatedCount + progress * (characters.length - estimatedCount));
      } else {
        const ranges = audio.buffered;
        const length = Math.max(estimate, ranges.length ? ranges.end(ranges.length - 1) : 0);
        estimatedAt = currentTime;
        estimatedCount = Math.min(characters.length - 1, (currentTime / length) * characters.length);
        count = Math.ceil(estimatedCount);
      }
      if (count > shown) {
        shown = count;
        setVisible(shown);
      }
      if (!audio.paused && shown < characters.length) frame = requestAnimationFrame(update);
    };
    audio.addEventListener('playing', update);
    audio.addEventListener('timeupdate', update);
    update();
    return () => {
      cancelAnimationFrame(frame);
      audio.removeEventListener('playing', update);
      audio.removeEventListener('timeupdate', update);
    };
  }, [audio, characters]);

  return <span aria-hidden="true">{characters.slice(0, visible).join('')}</span>;
}

function VoicePlayback({ src, transcript, language }: { src: string; transcript: string; language: UiLanguage }) {
  const chinese = language === 'zh-CN';
  const audio = useRef<HTMLAudioElement>(null);
  useLayoutEffect(() => {
    // Revoking a URL alone does not stop a clip that was already buffered.
    const player = audio.current;
    return () => player?.pause();
  }, [src]);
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
          aria-label={
            playing ? (chinese ? '暂停录音' : 'Pause recording') : chinese ? '回听我的录音' : 'Play my recording'
          }
          onClick={() => void toggle()}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <div className="voice-player-main">
          <span>{chinese ? '我的录音' : 'My recording'}</span>
          <input
            type="range"
            min="0"
            max="100"
            step="0.1"
            value={percent}
            aria-label={chinese ? '录音进度' : 'Recording progress'}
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
            setDuration(Number.isFinite(nextDuration) && nextDuration > 0 ? nextDuration : 0);
          }}
          onTimeUpdate={event => setPosition(event.currentTarget.currentTime)}
          onEnded={event => {
            event.currentTarget.currentTime = 0;
            setPlaying(false);
            setPosition(0);
          }}
        />
      </div>
      <span className="voice-transcript">
        {chinese ? '识别文字：' : 'Transcript: '}
        {transcript}
      </span>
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
      {item.asked && <p className="asked">{item.asked}</p>}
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
