import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Play, Search, Square, X } from 'lucide-react';
import { apiSound, RequestError } from './chat-api';
import { serviceNames, spaced, useUiLanguage } from './i18n';
import type { OutsideVoice, Voice, VoiceGroup, Voices } from '@meetmomo/momo-contract';
import './voice-picker.css';

export const voicePickerCopy = {
  'zh-CN': {
    title: '选择朗读音色',
    close: '关闭音色选择',
    intro: '都是 AI 合成的声音。试听读的是固定的一句话，不含你的聊天内容。',
    services: '供应商',
    count: (count: number) => `${count} 个音色`,
    search: '搜索音色',
    searchHint: '搜名字或特点，例如「温柔」',
    language: '语言',
    languages: { zh: '中文', yue: '粤语', en: '英语', other: '其他语言' },
    speaker: '声音',
    speakers: { all: '全部', woman: '女声', man: '男声', child: '童声' },
    sample: (name: string) => `试听 ${name}`,
    stop: (name: string) => `停止试听 ${name}`,
    current: '使用中',
    loading: '正在读取音色…',
    unreachable: '没能读到音色。请检查连接后再试。',
    unavailable: '暂时读不到这家的音色。',
    retry: '再试一次',
    empty: '没有符合的音色。',
    failures: {
      limit: '今天的试听额度用完了，明天恢复。不试听也可以直接选用。',
      sample: '这个音色暂时不能试听，请稍后再试。',
      stale: '资料在别处更新过。请关闭设置，重新打开后再换。',
      save: '没能换成这个音色，请重试。'
    },
    picked: (name: string, service: string) => `已选 ${name} · ${service}`,
    receiver: (service: string, host: string) =>
      `打开自动朗读后，新回复的文字会发给${spaced(service)}（${host}）合成声音，里面可能提到你说过的事。`,
    moved: (service: string, host: string) =>
      `自动朗读开着。换用后，新回复的文字改发给${spaced(service)}（${host}）合成声音，里面可能提到你说过的事。`,
    cancel: '取消',
    use: '使用这个音色',
    agree: '同意并使用',
    saving: '正在更换…'
  },
  en: {
    title: 'Choose a reading voice',
    close: 'Close voice selection',
    intro: 'All voices are AI-generated. Samples read one fixed sentence, never anything from your chats.',
    services: 'Providers',
    count: (count: number) => `${count} voices`,
    search: 'Search voices',
    searchHint: 'Search by name or style',
    language: 'Language',
    languages: { zh: 'Chinese', yue: 'Cantonese', en: 'English', other: 'Other languages' },
    speaker: 'Speaker',
    speakers: { all: 'All', woman: 'Women', man: 'Men', child: 'Children' },
    sample: (name: string) => `Play a sample of ${name}`,
    stop: (name: string) => `Stop the sample of ${name}`,
    current: 'In use',
    loading: 'Loading voices…',
    unreachable: 'The voices could not be loaded. Check the connection and try again.',
    unavailable: 'These voices cannot be loaded right now.',
    retry: 'Try again',
    empty: 'No matching voices.',
    failures: {
      limit: 'Today’s samples are used up and come back tomorrow. You can still choose a voice without one.',
      sample: 'This voice cannot be sampled right now. Try again later.',
      stale: 'Your settings were updated elsewhere. Close them, open them again and then change the voice.',
      save: 'Could not change the voice. Try again.'
    },
    picked: (name: string, service: string) => `Selected: ${name} · ${service}`,
    receiver: (service: string, host: string) =>
      `Once reading aloud is on, the text of new replies goes to ${service} (${host}) to be turned into speech. It may mention things you told Momo.`,
    moved: (service: string, host: string) =>
      `Reading aloud is on. With this voice, the text of new replies goes to ${service} (${host}) instead. It may mention things you told Momo.`,
    cancel: 'Cancel',
    use: 'Use this voice',
    agree: 'Agree and use',
    saving: 'Changing…'
  }
} as const;
type Failure = keyof (typeof voicePickerCopy)['zh-CN']['failures'];

// One sample at a time. Each is fetched once and then kept until the picker closes.
function useSamples(failed: (reason?: Failure) => void) {
  const [sounding, setSounding] = useState<{ id: OutsideVoice; loading: boolean }>();
  const player = useRef<{ audio?: HTMLAudioElement; asking?: AbortController; urls: Map<OutsideVoice, string> }>({
    urls: new Map()
  }).current;
  function stop() {
    player.asking?.abort();
    player.asking = undefined;
    player.audio?.pause();
    setSounding(undefined);
  }
  async function play(id: OutsideVoice) {
    stop();
    failed(undefined);
    const asking = new AbortController();
    player.asking = asking;
    const audio = (player.audio ??= new Audio());
    setSounding({ id, loading: true });
    try {
      const url =
        player.urls.get(id) ?? URL.createObjectURL(await apiSound('/voices/sample', { voice: id }, asking.signal));
      player.urls.set(id, url);
      if (player.asking !== asking) return;
      audio.src = url;
      audio.onended = stop;
      await audio.play();
      if (player.asking === asking) setSounding({ id, loading: false });
    } catch (error) {
      if (player.asking !== asking) return;
      stop();
      // The browser no longer counts the click after a long wait. The sample is here, so the next click plays it.
      if (error instanceof DOMException && error.name === 'NotAllowedError') return;
      failed(error instanceof RequestError && error.status === 409 ? 'limit' : 'sample');
    }
  }
  useEffect(
    () => () => {
      stop();
      for (const url of player.urls.values()) URL.revokeObjectURL(url);
      player.urls.clear();
    },
    []
  );
  return { sounding, play, stop };
}

const kinds = ['zh', 'yue', 'en', 'other'] as const;
type Kind = (typeof kinds)[number];
const speakers = ['woman', 'man', 'child'] as const;
const kindOf = ({ language }: Voice): Kind => kinds.find(kind => kind === language) ?? 'other';
const holds = ({ voices }: VoiceGroup, id?: string) => voices.some(voice => voice.id === id);

export function VoicePicker({
  list,
  failed: unreachable,
  reload,
  reading,
  choose,
  close
}: {
  list?: Voices;
  failed: boolean;
  reload: () => void;
  // Reading aloud is on, so a voice of another service moves new replies there at once.
  reading: boolean;
  choose: (voice: OutsideVoice, receiver: string) => Promise<void>;
  close: () => void;
}) {
  const language = useUiLanguage();
  const text = voicePickerCopy[language];
  const names = serviceNames[language];
  const dialog = useRef<HTMLDialogElement>(null);
  const rows = useRef<HTMLUListElement>(null);
  const [service, setService] = useState<VoiceGroup['service']>();
  const [kind, setKind] = useState<Kind>();
  const [speaker, setSpeaker] = useState<Voice['speaker']>();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<OutsideVoice>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const samples = useSamples(setFailure);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const groups = list?.groups ?? [];
  const inUse = groups.find(({ service }) => list!.selected.startsWith(`${service}/`));
  const group = groups.find(group => group.service === service) ?? inUse ?? groups[0];
  const picked = chosen ?? list?.selected;
  const pickedGroup = groups.find(group => holds(group, picked));
  const pickedVoice = pickedGroup?.voices.find(({ id }) => id === picked);
  const moves = reading && !!pickedGroup && pickedGroup !== inUse;

  const present = kinds.filter(kind => group?.voices.some(voice => kindOf(voice) === kind));
  const own = group?.voices.find(({ id }) => id === picked);
  const start = own ? kindOf(own) : language === 'en' ? 'en' : 'zh';
  const shownKind = [kind, start].find(wanted => wanted && present.includes(wanted)) ?? present[0];
  const wanted = search.trim().toLowerCase();
  const languageName = new Intl.DisplayNames([language], { type: 'language' });
  const details = (voice: Voice) =>
    [kindOf(voice) === 'other' ? languageName.of(voice.language) : undefined, voice.description]
      .filter(Boolean)
      .join(' · ');
  // A search looks through every language, so nobody has to guess where a voice is filed.
  const shown = (group?.voices ?? []).filter(
    voice =>
      (!speaker || voice.speaker === speaker) &&
      (wanted
        ? `${voice.name} ${details(voice)} ${voice.id}`.toLowerCase().includes(wanted)
        : kindOf(voice) === shownKind)
  );
  const position = `${group?.service}/${shownKind}/${speaker}/${wanted}/${!!list}`;
  useEffect(() => {
    // The results of a search are read from the top.
    const row = wanted ? null : rows.current?.querySelector(':checked')?.closest('li');
    if (row) row.scrollIntoView({ block: 'center' });
    else rows.current?.scrollTo({ top: 0 });
  }, [position]);

  async function use() {
    if (busy || !pickedVoice || !pickedGroup) return;
    samples.stop();
    setBusy(true);
    setFailure(undefined);
    try {
      await choose(pickedVoice.id, pickedGroup.receiver);
    } catch (error) {
      setFailure(error instanceof RequestError && error.status === 409 ? 'stale' : 'save');
      setBusy(false);
    }
  }
  return (
    <dialog
      className="voice-picker"
      lang={language}
      ref={dialog}
      aria-labelledby="voice-picker-title"
      aria-describedby="voice-picker-intro"
      onCancel={event => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="voice-picker-heading">
        <h2 id="voice-picker-title">{text.title}</h2>
        <button type="button" aria-label={text.close} disabled={busy} onClick={close}>
          <X size={19} />
        </button>
        <p id="voice-picker-intro">{text.intro}</p>
      </div>
      {!list ? (
        <div className="voice-picker-notice" role="status">
          {unreachable ? (
            <>
              {text.unreachable}
              <button type="button" className="btn secondary" onClick={reload}>
                {text.retry}
              </button>
            </>
          ) : (
            text.loading
          )}
        </div>
      ) : (
        <fieldset className="voice-picker-body" disabled={busy}>
          <nav aria-label={text.services}>
            {groups.map(({ service, voices }) => (
              <button
                type="button"
                key={service}
                aria-current={service === group?.service ? 'true' : undefined}
                onClick={() => {
                  setService(service);
                  setKind(undefined);
                }}
              >
                {names[service]}
                <small>{text.count(voices.length)}</small>
              </button>
            ))}
          </nav>
          <div className="voice-picker-voices">
            {group?.unavailable ? (
              <div className="voice-picker-notice" role="status">
                {text.unavailable}
                <button type="button" className="btn secondary" onClick={reload}>
                  {text.retry}
                </button>
              </div>
            ) : (
              <>
                <div className="voice-picker-tools">
                  <label className="voice-search">
                    <Search size={16} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label={text.search}
                      placeholder={text.searchHint}
                      value={search}
                      onChange={event => setSearch(event.target.value)}
                    />
                  </label>
                  <div className="voice-filters">
                    {present.length > 1 && (
                      <div role="group" aria-label={text.language}>
                        {present.map(kind => (
                          <button
                            type="button"
                            key={kind}
                            aria-pressed={!wanted && kind === shownKind}
                            onClick={() => {
                              setSearch('');
                              setKind(kind);
                            }}
                          >
                            {text.languages[kind]}
                          </button>
                        ))}
                      </div>
                    )}
                    <div role="group" aria-label={text.speaker}>
                      {[undefined, ...speakers].map(who => (
                        <button
                          type="button"
                          key={who ?? 'all'}
                          aria-pressed={who === speaker}
                          onClick={() => setSpeaker(who)}
                        >
                          {text.speakers[who ?? 'all']}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                {shown.length ? (
                  <ul ref={rows}>
                    {shown.map(voice => {
                      const { id, name } = voice;
                      const sounding = samples.sounding?.id === id ? samples.sounding : undefined;
                      const about = details(voice);
                      return (
                        <li key={id}>
                          <button
                            type="button"
                            className="voice-sample"
                            aria-label={(sounding ? text.stop : text.sample)(name)}
                            aria-busy={sounding?.loading}
                            onClick={() => (sounding ? samples.stop() : void samples.play(id))}
                          >
                            {!sounding ? (
                              <Play size={15} />
                            ) : sounding.loading ? (
                              <LoaderCircle className="voice-waiting" size={16} />
                            ) : (
                              <Square size={13} />
                            )}
                          </button>
                          <label>
                            <input
                              type="radio"
                              name="reading-voice"
                              checked={id === picked}
                              onChange={() => setChosen(id)}
                            />
                            <span>
                              <b>{name}</b>
                              {id === list.selected && <em>{text.current}</em>}
                              {about && <small>{about}</small>}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="voice-picker-notice" role="status">
                    {text.empty}
                  </div>
                )}
              </>
            )}
          </div>
        </fieldset>
      )}
      <div className="voice-picker-footer">
        <div>
          {failure && <p role="alert">{text.failures[failure]}</p>}
          {pickedVoice && pickedGroup && (
            <p aria-live="polite">
              <b>{text.picked(pickedVoice.name, names[pickedGroup.service])}</b>
              {/* With reading aloud on, a voice of the same service changes nothing about where the text goes. */}
              {(!reading || moves) &&
                (moves ? text.moved : text.receiver)(names[pickedGroup.service], new URL(pickedGroup.receiver).host)}
            </p>
          )}
        </div>
        <button type="button" className="btn secondary" disabled={busy} onClick={close}>
          {text.cancel}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={busy || !pickedVoice || picked === list?.selected}
          onClick={() => void use()}
        >
          {busy ? text.saving : moves ? text.agree : text.use}
        </button>
      </div>
    </dialog>
  );
}
