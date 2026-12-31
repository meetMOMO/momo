import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { silentSeconds, type Doing } from '../../../web/src/pet/moods';
import { answer, greeting, type Line } from './lines';

export type Message = { id: number; from: 'you' | 'momo'; line: Line };
type Momo = {
  messages: Message[];
  // What stands in the bubble. Undefined once it was up long enough.
  line?: Line;
  // The last thing it said in the first screen. That stays: there its words are part of the page.
  words: Line;
  // Whether `line` is a remark about the page.
  aside: boolean;
  doing: Doing;
  // Says something of its own. `aside`: about what is on the page, not part of the conversation.
  say: (line: Line, aside?: boolean) => void;
  send: (text: string) => void;
  // Somebody is writing.
  listen: (on: boolean) => void;
};
const Context = createContext<Momo | undefined>(undefined);
export const useMomo = () => use(Context)!;

const thinkingMs = 900;
export function MomoProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [line, setLine] = useState<Line | undefined>(greeting);
  const [remark, setRemark] = useState<Line>();
  const [words, setWords] = useState(greeting);
  const [doing, setDoing] = useState<Doing>('idle');
  const [listening, listen] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const turn = useRef(0);
  const id = useRef(0);
  // An offer of help stays until the person writes again.
  const serious = useRef(false);
  const later = (ms: number, then: () => void) => timers.current.push(setTimeout(then, ms));
  const stop = () => timers.current.splice(0).forEach(clearTimeout);
  useEffect(() => stop, []);

  const speak = useCallback((next: Line) => {
    stop();
    serious.current = !!next.serious;
    setLine(next);
    setDoing('speak');
    const mouthMs = silentSeconds(next.text) * 1000;
    later(mouthMs, () => setDoing('idle'));
    if (!next.serious) later(mouthMs + 4500, () => setLine(undefined));
  }, []);
  const say = useCallback(
    (next: Line, aside = false) => {
      if (serious.current) return;
      speak(next);
      if (aside) setRemark(next);
      else setWords(next);
    },
    [speak]
  );
  const send = useCallback(
    (text: string) => {
      const said = text.trim();
      if (!said) return;
      stop();
      setMessages(all => [...all, { id: id.current++, from: 'you', line: { text: said } }]);
      setLine(undefined);
      setDoing('think');
      later(thinkingMs, () => {
        const reply = answer(said, turn.current++);
        setMessages(all => [...all, { id: id.current++, from: 'momo', line: reply }]);
        speak(reply);
        setWords(reply);
      });
    },
    [speak]
  );
  const value = useMemo(
    () => ({
      messages,
      line,
      words,
      aside: !!line && line === remark,
      doing: doing === 'idle' && listening ? ('listen' as const) : doing,
      say,
      send,
      listen
    }),
    [messages, line, words, remark, doing, listening, say, send]
  );
  return <Context value={value}>{children}</Context>;
}
