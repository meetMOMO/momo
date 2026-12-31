import { useEffect, useRef, useState } from 'react';
import { Wordmark } from '../marks';
import { Display, type Mood } from './display';
import { boards, part, type Board } from './firmware';
import { close, connect, install, ours, Trouble, type Link, type Stage, type Why } from './flash';
import { fill, languages, speak } from './words';
import type { Words } from './words/en';

type State =
  | { at: 'start' }
  | { at: 'connecting' }
  | { at: 'found'; link: Link }
  | { at: 'working'; stage: 'downloading' | Stage; share: number }
  | { at: 'done'; kept: boolean }
  // Halfway: the old firmware is gone and the new one is not complete.
  | { at: 'failed'; why: Why; halfway: boolean };

const mail = 'info@yeevorm.com';
const linux = 'sudo usermod -a -G dialout $USER';
const moods: Record<State['at'], Mood> = {
  start: 'asleep',
  connecting: 'busy',
  found: 'awake',
  working: 'busy',
  done: 'happy',
  failed: 'worried'
};

function useLanguage() {
  const [language, setLanguage] = useState(() =>
    speak([new URLSearchParams(location.search).get('lang'), localStorage.getItem('language'), ...navigator.languages])
  );
  const { words } = languages[language]!;
  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-Hans' : language;
    document.title = words.title;
  }, [language, words]);
  return {
    language,
    words,
    // In the address too, so that a copied link opens in the same language.
    choose(next: string) {
      localStorage.setItem('language', next);
      const address = new URL(location.href);
      address.searchParams.set('lang', next);
      history.replaceState(null, '', address);
      setLanguage(next);
    }
  };
}

export function Install() {
  const { language, words, choose } = useLanguage();
  const [board, setBoard] = useState<Board>();
  const [state, setState] = useState<State>({ at: 'start' });
  const [fresh, setFresh] = useState(false);
  const [log, setLog] = useState('');
  const write = (text: string) => setLog(old => old + text);
  const lost = useRef(false);

  const fail = (problem: unknown, why: Why, halfway = false) => {
    write(`${problem instanceof Error ? problem.message : String(problem)}\n`);
    setState({ at: 'failed', why: problem instanceof Trouble ? problem.why : why, halfway });
  };
  const find = () => {
    setState({ at: 'start' });
    boards().then(
      ([first]) => setBoard(first),
      problem => fail(problem, 'download')
    );
  };
  useEffect(find, []);

  // Once the old firmware is gone, leaving the page leaves a display that does not start.
  const writing = state.at === 'working' && state.stage !== 'downloading';
  useEffect(() => {
    if (!writing) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [writing]);

  async function plug(board: Board) {
    let port;
    try {
      port = await navigator.serial.requestPort(ours);
    } catch {
      return; // The list was closed.
    }
    setLog('');
    setFresh(false);
    setState({ at: 'connecting' });
    lost.current = false;
    try {
      const link = await connect(port, board, write);
      port.addEventListener(
        'disconnect',
        () => {
          lost.current = true;
          // While it works, the step that fails tells how far it came.
          setState(old => (old.at === 'found' ? { at: 'failed', why: 'lost', halfway: false } : old));
        },
        { once: true }
      );
      setState({ at: 'found', link });
    } catch (problem) {
      fail(problem, 'silent');
    }
  }

  async function put(board: Board, link: Link, erase: boolean) {
    let begun = false;
    const total = board.parts.reduce((sum, { size }) => sum + size, 0);
    try {
      // All of it first. A bad connection must not leave a board half done.
      let got = 0;
      setState({ at: 'working', stage: 'downloading', share: 0 });
      const files = await Promise.all(
        board.parts.map(one =>
          part(one, bytes => {
            got += bytes;
            setState({ at: 'working', stage: 'downloading', share: got / total });
          })
        )
      ).catch(problem => {
        throw new Trouble('download', problem);
      });
      if (lost.current) throw new Trouble('lost');
      begun = true;
      await install(link, board, files, erase, (stage, share) => setState({ at: 'working', stage, share }));
      setState({ at: 'done', kept: !erase });
    } catch (problem) {
      fail(problem, lost.current ? 'lost' : 'broken', begun);
    }
    await close(link.transport);
  }

  // Back to what was on it.
  async function leave({ loader, transport }: Link) {
    await loader.after('hard_reset').catch(() => {});
    await close(transport);
    setState({ at: 'start' });
  }

  const share = state.at === 'working' && state.stage !== 'erasing' ? state.share : state.at === 'done' ? 1 : 0;
  const about = board && { version: board.version, chip: board.chip, flash: board.flash };
  const say = (text: string) => fill(text, { ...about, mail });

  return (
    <div className="page">
      <header>
        <a href="/" aria-label="MOMO">
          <Wordmark />
        </a>
        <label>
          <span className="sr-only">{words.language}</span>
          <select value={language} onChange={event => choose(event.target.value)}>
            {Object.entries(languages).map(([id, { name }]) => (
              <option key={id} value={id} lang={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </header>

      <main>
        <Display mood={moods[state.at]} share={share} />
        <div className="desk">
          <h1>{words.heading}</h1>
          <p className="lead">{words.lead}</p>
          {board ? (
            <div className="board">
              <p>
                <strong>{board.name}</strong> <span>{say(words.firmware)}</span>
              </p>
              <p className="small">{words.model}</p>
            </div>
          ) : (
            state.at !== 'failed' && <p className="small">{words.loading}</p>
          )}

          <section className="step" aria-live="polite">
            {!('serial' in navigator) ? (
              <NoUsb words={words} />
            ) : state.at === 'failed' ? (
              <>
                <h2>{words[state.why]}</h2>
                <p>{say(words[`${state.why}Help`])}</p>
                {state.halfway && <p>{words.halfway}</p>}
                <button className="main" onClick={() => (board ? plug(board) : find())}>
                  {words.again}
                </button>
              </>
            ) : !board ? null : state.at === 'start' ? (
              <>
                <button className="main" onClick={() => plug(board)}>
                  {words.connect}
                </button>
                <p className="small">{words.connectHint}</p>
              </>
            ) : state.at === 'connecting' ? (
              <h2>{words.connecting}</h2>
            ) : state.at === 'found' ? (
              <>
                <h2>{words.found}</h2>
                {state.link.keeps ? (
                  <>
                    <p>{fresh ? words.startFreshHint : words.keeps}</p>
                    <label className="check">
                      <input type="checkbox" checked={fresh} onChange={event => setFresh(event.target.checked)} />
                      {words.startFresh}
                    </label>
                  </>
                ) : (
                  <p>{words.wipes}</p>
                )}
                <div className="row">
                  <button className="main" onClick={() => put(board, state.link, fresh || !state.link.keeps)}>
                    {say(fresh || !state.link.keeps ? words.eraseInstall : words.install)}
                  </button>
                  <button className="plain" onClick={() => leave(state.link)}>
                    {words.cancel}
                  </button>
                </div>
              </>
            ) : state.at === 'working' ? (
              <>
                <h2>{words[state.stage]}</h2>
                <Progress state={state} label={words[state.stage]} language={language} />
                <p className="small">{words.stay}</p>
              </>
            ) : (
              <>
                <h2>{words.done}</h2>
                {state.kept ? (
                  <p>{words.doneKept}</p>
                ) : (
                  <ol>
                    <li>{words.doneFresh}</li>
                    <li>{words.nextApp}</li>
                    <li>{words.nextPick}</li>
                    <li>{words.nextWifi}</li>
                  </ol>
                )}
                <p className="small">{words.dark}</p>
                <button className="plain" onClick={() => plug(board)}>
                  {words.another}
                </button>
              </>
            )}
          </section>
        </div>
      </main>

      <section className="help">
        <h2>{words.help}</h2>
        <div>
          <Answer question={words.listQ}>{words.listA}</Answer>
          <Answer question={words.linuxQ}>
            {words.linuxA} <code>{linux}</code>
          </Answer>
          <Answer question={words.stopQ}>{words.stopA}</Answer>
          <Answer question={words.dataQ}>{words.dataA}</Answer>
          {log && (
            <details>
              <summary>{words.log}</summary>
              <p>{say(words.logHint)}</p>
              <pre>{log}</pre>
              <Copy text={log} words={words}>
                {words.copyLog}
              </Copy>
            </details>
          )}
        </div>
      </section>

      <footer>
        <p>
          {words.credit} <a href="/licenses.txt">{words.licenses}</a>
        </p>
        <p>{words.apart}</p>
        <p>
          YEEVORM BV <a href={`mailto:${mail}`}>{mail}</a>
        </p>
      </footer>
    </div>
  );
}

function Progress({ state, label, language }: { state: State & { at: 'working' }; label: string; language: string }) {
  // Nobody knows how far an erase is.
  if (state.stage === 'erasing') return <progress aria-label={label} />;
  return (
    <div className="row">
      <progress aria-label={label} value={state.share} />
      <span className="percent" aria-hidden="true">
        {new Intl.NumberFormat(language, { style: 'percent' }).format(Math.floor(state.share * 100) / 100)}
      </span>
    </div>
  );
}

function NoUsb({ words }: { words: Words }) {
  return (
    <>
      <h2>{words.noUsb}</h2>
      <p>{words.noUsbHelp}</p>
      <Copy text={location.href} words={words}>
        {words.copyLink}
      </Copy>
    </>
  );
}

function Copy({ text, words, children }: { text: string; words: Words; children: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button className="plain" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>
      {copied ? words.copied : children}
    </button>
  );
}

function Answer({ question, children }: { question: string; children: React.ReactNode }) {
  return (
    <details>
      <summary>{question}</summary>
      <p>{children}</p>
    </details>
  );
}
