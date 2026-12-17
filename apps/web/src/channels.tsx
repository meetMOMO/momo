import { useEffect, useRef, useState } from 'react';
import { api, accountChannel, chatApi } from './chat-api';
interface Channels {
  user: string;
  available: { greeting: boolean; speech: boolean };
  greeting: boolean;
  speech: boolean;
  paused: boolean;
  inbox: { id: string; body: string; read_at: string | null }[];
}
export const tabId = crypto.randomUUID();
export function announceChange(type: 'account' | 'agent' = 'account') {
  const bus = new BroadcastChannel(accountChannel);
  bus.postMessage({ tab: tabId, type });
  bus.close();
}
export function ChannelsPanel({
  user,
  onAudio,
  reset
}: {
  user: string;
  onAudio: (allowed: boolean) => void;
  reset: () => void;
}) {
  const [status, setStatus] = useState<Channels>();
  const [error, setError] = useState('');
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
        onAudio(next.speech);
        setStatus(next);
      } catch {
        if (!guard.signal.aborted) {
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
  }, [version, user, onAudio, reset]);
  async function change(path: string, body?: unknown) {
    setError('');
    try {
      await api(path, body ? 'PUT' : 'POST', body);
      bump(v => v + 1);
      announceChange();
    } catch {
      setError('操作未完成，请重试。');
    }
  }
  if (!status || (!status.available.speech && !status.available.greeting)) return null;
  return (
    <section className="channel-panel">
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
          自动朗读新回复 · 合成语音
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
            允许站内问候
          </label>
          {status.paused && <button onClick={() => void change('/greeting/resume')}>主动恢复问候</button>}
          <details>
            <summary>问候 · {status.inbox.filter(g => !g.read_at).length} 条未读</summary>
            {status.inbox.map(g => (
              <div key={g.id}>
                {g.body}
                {!g.read_at && <button onClick={() => void change(`/greeting/${g.id}/read`)}>标为已读</button>}
              </div>
            ))}
          </details>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function useSpeech(allowed: boolean) {
  const [playing, setPlaying] = useState('');
  const [failure, setFailure] = useState('');
  const current = useRef<{ audio: HTMLAudioElement; id?: string } | undefined>(undefined);
  function stop() {
    const play = current.current;
    current.current = undefined;
    setPlaying('');
    if (!play) return;
    play.audio.onended = null;
    play.audio.onerror = null;
    play.audio.pause();
    play.audio.removeAttribute('src');
    play.audio.load();
    if (play.id) void api(`/audio/${play.id}`, 'DELETE').catch(() => {});
  }
  async function speak(reply: string) {
    if (!allowed) return;
    stop();
    setFailure('');
    setPlaying(reply);
    const audio = new Audio();
    const play: { audio: HTMLAudioElement; id?: string } = { audio };
    current.current = play;
    const fail = () => {
      if (current.current === play) {
        stop();
        setFailure('语音暂不可用，文字仍可查看。');
      }
    };
    try {
      const ticket = await api<{ id: string }>(`/speech/${reply}`, 'POST');
      if (current.current !== play) {
        void api(`/audio/${ticket.id}`, 'DELETE').catch(() => {});
        return;
      }
      play.id = ticket.id;
      audio.onended = stop;
      audio.onerror = fail;
      audio.src = `${chatApi}/audio/${ticket.id}`;
      await audio.play();
    } catch {
      fail();
    }
  }
  useEffect(() => {
    if (!allowed) stop();
    return stop;
  }, [allowed]);
  return { playing, failure, speak, stop };
}
