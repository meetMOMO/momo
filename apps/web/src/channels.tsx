import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, accountChannel, chatApi, localChat } from './chat-api';
import { useUiLanguage } from './i18n';
import type { Channels } from '@meetmomo/momo-contract';

const copy = {
  'zh-CN': {
    panel: '问候与语音',
    localSpeech: '本机自动朗读新回复',
    speech: '自动朗读新回复 · 合成语音',
    greeting: '允许站内问候',
    resumeGreeting: '主动恢复问候',
    inboxSummary: (count: number) => `问候 · ${count} 条未读`,
    markRead: '标为已读',
    operationFailed: '操作未完成，请重试。',
    speechUnavailable: '语音暂不可用，文字仍可查看。'
  },
  en: {
    panel: 'Greetings and speech',
    localSpeech: 'Read new replies aloud on this device',
    speech: 'Read new replies aloud · synthetic speech',
    greeting: 'Allow in-app greetings',
    resumeGreeting: 'Resume greetings',
    inboxSummary: (count: number) => `Greetings · ${count} unread`,
    markRead: 'Mark as read',
    operationFailed: 'The action did not complete. Try again.',
    speechUnavailable: 'Speech is temporarily unavailable. You can still read the text.'
  }
} as const;

export const tabId = crypto.randomUUID();
export function announceChange(type: 'account' | 'agent' | 'speech' = 'account') {
  const bus = new BroadcastChannel(accountChannel);
  bus.postMessage({ tab: tabId, type });
  bus.close();
}
export function ChannelsPanel({
  user,
  onAudio,
  onInput,
  reset
}: {
  user: string;
  onAudio: (allowed: boolean) => void;
  onInput: (available: boolean) => void;
  reset: () => void;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const [status, setStatus] = useState<Channels>();
  const [failed, setFailed] = useState(false);
  const [version, bump] = useState(0);
  useEffect(() => {
    const guard = new AbortController();
    let reading = false;
    async function load() {
      if (reading) return;
      reading = true;
      try {
        const next = await api<Channels>('/channels', 'GET', undefined, guard.signal);
        if (guard.signal.aborted) return;
        if (next.user !== user) {
          reset();
          return;
        }
        onInput(localChat && next.available.input === true);
        onAudio(next.available.speech && next.speech);
        setStatus(next);
      } catch {
        if (!guard.signal.aborted) {
          onInput(false);
          onAudio(false);
          setStatus(undefined);
        }
      } finally {
        reading = false;
      }
    }
    void load();
    const timer = setInterval(load, 2500);
    return () => {
      clearInterval(timer);
      guard.abort();
    };
  }, [version, user, onAudio, onInput, reset]);
  async function change(path: string, body?: unknown) {
    setFailed(false);
    try {
      await api(path, body ? 'PUT' : 'POST', body);
      bump(v => v + 1);
      announceChange(path === '/speech' ? 'speech' : 'account');
    } catch {
      setFailed(true);
    }
  }
  if (!status || (!status.available.speech && !status.available.greeting)) return null;
  return (
    <section className="channel-panel" aria-label={text.panel}>
      {status.available.speech && (
        <label>
          <input
            type="checkbox"
            checked={status.speech}
            onChange={e => {
              if (!e.target.checked) onAudio(false);
              void change('/speech', { enabled: e.target.checked });
            }}
          />{' '}
          {localChat ? text.localSpeech : text.speech}
        </label>
      )}
      {status.available.greeting && (
        <>
          <label>
            <input
              type="checkbox"
              checked={status.greeting}
              onChange={e =>
                void change('/greeting', {
                  enabled: e.target.checked,
                  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null
                })
              }
            />{' '}
            {text.greeting}
          </label>
          {status.paused && <button onClick={() => void change('/greeting/resume')}>{text.resumeGreeting}</button>}
          <details>
            <summary>{text.inboxSummary(status.inbox.filter(g => !g.read_at).length)}</summary>
            {status.inbox.map(g => (
              <div key={g.id}>
                {g.body}
                {!g.read_at && <button onClick={() => void change(`/greeting/${g.id}/read`)}>{text.markRead}</button>}
              </div>
            ))}
          </details>
        </>
      )}
      {failed && <p role="alert">{text.operationFailed}</p>}
    </section>
  );
}
export function useSpeech(allowed: boolean) {
  const language = useUiLanguage();
  const text = copy[language];
  const [playing, setPlaying] = useState('');
  const [failed, setFailed] = useState(false);
  const current = useRef<{ audio: HTMLAudioElement; id?: string } | undefined>(undefined);
  function stop() {
    const play = current.current;
    current.current = undefined;
    setPlaying('');
    if (!play) return;
    play.audio.onended = null;
    play.audio.onerror = null;
    play.audio.oncanplay = null;
    play.audio.pause();
    play.audio.removeAttribute('src');
    play.audio.load();
    if (play.id) void api(`/audio/${play.id}`, 'DELETE').catch(() => {});
  }
  async function speak(reply: string, sentAt?: number) {
    if (!allowed) return;
    const displayedAt = Date.now();
    stop();
    setFailed(false);
    setPlaying(reply);
    const audio = new Audio();
    const play: { audio: HTMLAudioElement; id?: string } = { audio };
    current.current = play;
    const fail = () => {
      if (current.current === play) {
        stop();
        setFailed(true);
      }
    };
    try {
      const ticket = await api<{ id: string; committedAt?: number; tone?: string; config?: string }>(
        `/speech/${reply}`,
        'POST'
      );
      if (current.current !== play) {
        void api(`/audio/${ticket.id}`, 'DELETE').catch(() => {});
        return;
      }
      play.id = ticket.id;
      if (localChat && sentAt && ticket.committedAt) {
        const { committedAt, tone, config } = ticket;
        audio.oncanplay = () => {
          audio.oncanplay = null;
          if (current.current === play)
            window.dispatchEvent(
              new CustomEvent('momo-speech-sample', {
                detail: { sentAt, committedAt, displayedAt, playableAt: Date.now(), tone, config }
              })
            );
        };
      }
      audio.onended = stop;
      audio.onerror = fail;
      audio.src = `${chatApi}/audio/${ticket.id}`;
      await audio.play();
    } catch {
      fail();
    }
  }
  useLayoutEffect(() => {
    if (!allowed) {
      stop();
      setFailed(false);
    }
    return stop;
  }, [allowed]);
  return { playing, failure: failed ? text.speechUnavailable : '', speak, stop };
}
