import { ListMusic, Music2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { UiLanguage } from './i18n';
import { music, sound, useMusic } from './music';

const copy = {
  'zh-CN': {
    music: '音乐',
    songs: '歌曲列表',
    all: '全部播放',
    any: '随便放一首',
    play: '播放',
    pause: '暂停',
    previous: '上一首',
    next: '下一首',
    stop: '关掉音乐',
    blocked: '点一下播放',
    failed: '这首现在放不了',
    progress: '播放进度'
  },
  en: {
    music: 'Music',
    songs: 'Songs',
    all: 'Play all',
    any: 'Play any song',
    play: 'Play',
    pause: 'Pause',
    previous: 'Previous song',
    next: 'Next song',
    stop: 'Turn the music off',
    blocked: 'Tap to play',
    failed: 'This song cannot be played now',
    progress: 'Progress'
  }
} satisfies Record<UiLanguage, object>;

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
function Elapsed({ ms, label }: { ms: number; label: string }) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const tick = () => setAt(Math.min(ms, (sound?.currentTime ?? 0) * 1000));
    tick();
    sound?.addEventListener('timeupdate', tick);
    return () => sound?.removeEventListener('timeupdate', tick);
  }, [ms]);
  return (
    <>
      <progress max={ms} value={at} aria-label={label} />
      <span className="music-time">
        {clock(at)} / {clock(ms)}
      </span>
    </>
  );
}

// What is playing, above the message box (MOMO-US-702). Nothing of it shows on a server without music.
export function MusicBar({ language, open }: { language: UiLanguage; open: boolean }) {
  const { state, blocked, failed } = useMusic();
  const text = copy[language];
  if (!state) return null;
  const song = state.state === 'stopped' || state.at === undefined ? undefined : state.songs[state.at];
  if (!song && !open) return null;
  const playing = state.state === 'playing' && !blocked;
  return (
    <section className="music-bar" aria-label={text.music}>
      {song && (
        <div className="music-now">
          <Music2 size={16} aria-hidden="true" />
          <b>{song.title}</b>
          {failed ? <span role="status">{text.failed}</span> : <Elapsed ms={song.ms} label={text.progress} />}
          <button type="button" aria-label={text.previous} onClick={() => music.press({ do: 'previous' })}>
            <SkipBack size={17} />
          </button>
          <button
            type="button"
            aria-label={blocked ? text.blocked : playing ? text.pause : text.play}
            onClick={() => (blocked ? music.unblock() : music.press({ do: playing ? 'pause' : 'resume' }))}
          >
            {playing ? <Pause size={17} /> : <Play size={17} />}
            {blocked && text.blocked}
          </button>
          <button type="button" aria-label={text.next} onClick={() => music.press({ do: 'next' })}>
            <SkipForward size={17} />
          </button>
          <button type="button" aria-label={text.stop} onClick={() => music.press({ do: 'stop' })}>
            <X size={17} />
          </button>
        </div>
      )}
      {open && (
        <div className="music-songs">
          <div>
            <button type="button" onClick={() => music.press({ do: 'play', all: true })}>
              {text.all}
            </button>
            <button type="button" onClick={() => music.press({ do: 'play' })}>
              {text.any}
            </button>
          </div>
          <ol aria-label={text.songs}>
            {state.songs.map(({ id, title, ms }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-current={id === song?.id || undefined}
                  onClick={() => music.press({ do: 'play', song: id })}
                >
                  <span>{title}</span>
                  <span className="music-time">{clock(ms)}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
export function MusicToggle({
  language,
  open,
  toggle
}: {
  language: UiLanguage;
  open: boolean;
  toggle: (open: boolean) => void;
}) {
  const { state } = useMusic();
  if (!state) return null;
  return (
    <button type="button" className="guide-toggle" aria-expanded={open} onClick={() => toggle(!open)}>
      <ListMusic size={16} aria-hidden="true" />
      {copy[language].music}
    </button>
  );
}
