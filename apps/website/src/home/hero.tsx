import { Composer } from '../chat/composer';
import { openers } from '../chat/lines';
import { useMomo } from '../chat/momo-context';
import { Scene } from '../light/scene';
import { Stroke } from '../pencil';
import { Dots, Said } from '../pet/momo';

// What the cat says is the headline. There is no bubble: a pencil stroke says who is talking, like in a cartoon.
export function Hero() {
  const { send, doing, words, messages } = useMomo();
  const asked = messages.findLast(({ from }) => from === 'you');
  const thinking = doing === 'think';
  const answered = thinking || messages.at(-1)?.line === words;
  const length = Array.from(words.text).length;
  const size = words.serious ? 'help' : length <= 8 ? 'xl' : length <= 17 ? 'l' : 'm';
  return (
    <Scene light="morning" className="hero" aria-labelledby="hero-title">
      <div className="hero-frame">
        <div data-stage="hero" className="hero-stage" aria-hidden="true" />
        <div className="hero-talk">
          <div className="hero-words" data-size={thinking ? 'xl' : size}>
            <h1 id="hero-title" className={asked && answered ? 'sr-only' : undefined}>
              MOMO，一只住在桌上的 AI 猫
            </h1>
            {asked && answered && (
              <p className="asked">
                <span>你说</span>
                {asked.line.text}
              </p>
            )}
            <div className="says" aria-live="polite">
              {thinking ? (
                <Dots />
              ) : (
                <p key={words.text}>
                  <Said line={words} />
                </p>
              )}
            </div>
            <Stroke key={thinking ? 'think' : words.text} />
          </div>
          <Composer />
          <ul className="openers" aria-label="可以这样开头">
            {openers.map(text => (
              <li key={text}>
                <button type="button" disabled={thinking} onClick={() => send(text)}>
                  {text}
                </button>
              </li>
            ))}
          </ul>
          <p className="fine">先说清楚：我现在说的是背好的台词，实时对话还没接上。</p>
        </div>
      </div>
    </Scene>
  );
}
