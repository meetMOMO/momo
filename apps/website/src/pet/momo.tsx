import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { Composer } from '../chat/composer';
import { places, type Line } from '../chat/lines';
import { useMomo } from '../chat/momo-context';
import { lights } from '../light/room';
import { CatCanvas, type Seat } from './cat-canvas';

const pokes: Line[] = [
  { text: '点我干嘛？我在上班。', tone: 'warm' },
  { text: '摸可以，别弄乱我的条纹。', tone: 'bright' },
  { text: '按住我左右拖，背面也很好看。', tone: 'warm' }
];

type Box = { stage: string; left: number; top: number; width: number };
// The places kept free for the cat on this page, each in a room. It takes the one that is on the screen.
function findBox(): Box | undefined {
  for (const element of document.querySelectorAll<HTMLElement>('[data-stage]')) {
    const { left, top, width, height } = element.getBoundingClientRect();
    const stage = element.dataset.stage!;
    const below = stage !== 'hero' && top + height * 0.7 > innerHeight;
    if (top + height * 0.5 > innerHeight * 0.16 && !below)
      return { stage, left: left + scrollX, top: top + scrollY, width };
  }
}
function seatOf(stage?: string): Seat | undefined {
  const place = stage && document.querySelector<HTMLElement>(`[data-stage="${stage}"]`);
  const room = place && place.closest<HTMLElement>('[data-light]');
  return room ? { place, room, light: lights[room.dataset.light as keyof typeof lights] } : undefined;
}

// One cat for the whole site. It sits in the first screen, and once that is scrolled away it jumps into the corner and
// comments on what is there. Where the page ends there is sun again, so it comes back. It is always the same canvas, so
// nothing loads twice.
export function Momo() {
  const { line, aside, doing, say } = useMomo();
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box>();
  const docked = !box;
  const stage = box?.stage;
  const [seat, setSeat] = useState<Seat>();
  const [open, setOpen] = useState(false);
  const [hopping, setHopping] = useState(false);

  const measure = useCallback(() => {
    const next = findBox();
    setBox(old =>
      old?.stage === next?.stage && old?.left === next?.left && old?.top === next?.top && old?.width === next?.width
        ? old
        : next
    );
  }, []);
  useLayoutEffect(() => {
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(document.body);
    for (const element of document.querySelectorAll('[data-stage]')) resize.observe(element);
    window.addEventListener('scroll', measure, { passive: true });
    return () => {
      resize.disconnect();
      window.removeEventListener('scroll', measure);
    };
  }, [measure, pathname]);
  useLayoutEffect(() => setSeat(seatOf(stage)), [stage, pathname]);

  // Where it was drawn last, for the jump from there.
  const before = useRef<{ stage?: string; rect: DOMRect }>(undefined);
  useLayoutEffect(() => {
    const element = root.current!;
    const rect = element.getBoundingClientRect();
    const last = before.current;
    before.current = { stage, rect };
    if (!last || last.stage === stage || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const [x, y, scale] = [last.rect.left - rect.left, last.rect.top - rect.top, last.rect.width / rect.width];
    const at = (part: number, lift: number) =>
      `translate(${x * part}px, ${y * part - lift}px) scale(${1 + (scale - 1) * part})`;
    setHopping(true);
    const hop = element.animate(
      [
        { transform: at(1, 0), easing: 'cubic-bezier(.3,0,.6,1)' },
        { transform: at(0.45, 90), easing: 'cubic-bezier(.4,0,.7,1)', offset: 0.5 },
        { transform: at(0, 0), easing: 'ease-out', offset: 0.86 },
        { transform: 'translate(0, 6px) scale(1.04, .94)', offset: 0.93 },
        { transform: 'none' }
      ],
      { duration: 620 }
    );
    hop.onfinish = () => setHopping(false);
    return () => {
      hop.cancel();
      setHopping(false);
    };
  }, [stage]);
  // On the stage it moves with the page. Its last place on the screen has to be known when the jump begins.
  useEffect(() => {
    const keep = () => {
      if (before.current && !hopping) before.current.rect = root.current!.getBoundingClientRect();
    };
    window.addEventListener('scroll', keep, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', keep, { capture: true });
  }, [hopping]);

  const poked = useRef(0);
  function poke() {
    if (docked) setOpen(!open);
    else say(pokes[poked.current++ % pokes.length]!);
  }
  const chatting = docked && open;
  return (
    <div
      ref={root}
      className="momo"
      data-docked={docked || undefined}
      data-page={pathname === '/custom' ? 'custom' : undefined}
      data-at={stage}
      data-hopping={hopping || undefined}
      style={box && ({ left: box.left, top: box.top, width: box.width } as CSSProperties)}
    >
      <CatCanvas
        state={{ doing, tone: line?.tone }}
        seat={seat}
        label={docked ? (open ? '收起对话' : '和 MOMO 说话') : '戳一下 MOMO'}
        poke={poke}
      />
      {docked && !hopping && !chatting && (
        <div className="remark" aria-live="polite" hidden={!aside}>
          {aside && line && <Phrases of={line.text} />}
        </div>
      )}
      {chatting && !hopping && <Panel close={() => setOpen(false)} />}
    </div>
  );
}

export const Dots = () => (
  <span className="dots" role="img" aria-label="MOMO 在想">
    <i />
    <i />
    <i />
  </span>
);
// Lines of Chinese may break anywhere, even inside a word. Here they break after a comma or a full stop first.
export const Phrases = ({ of }: { of: string }) =>
  (of.match(/[^，。？！…、]+[，。？！…、」]*/g) ?? [of]).map((part, i) => (
    <span className="phrase" key={i}>
      {part}
    </span>
  ));
export function Said({ line }: { line: Line }) {
  return (
    <>
      {line.serious ? line.text : <Phrases of={line.text} />}
      {/* A space before a name in Latin letters. */}
      {line.go && <Link to={places[line.go].to}>{`去${places[line.go].label}`.replace(/^去(?=\w)/, '去看 ')}</Link>}
    </>
  );
}

function Panel({ close }: { close: () => void }) {
  const { messages, doing } = useMomo();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // In newer browsers this returns a promise, which React would take for a clean-up.
    void end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, doing]);
  return (
    <section
      className="panel"
      aria-label="和 MOMO 对话"
      onKeyDown={event => event.key === 'Escape' && !event.nativeEvent.isComposing && close()}
    >
      <header>
        <b>MOMO</b>
        <span>试聊，说的是预设台词</span>
        <button type="button" aria-label="收起对话" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <div className="talk" role="log">
        {!messages.length && <p data-from="momo">说吧，我听着。</p>}
        {messages.map(({ id, from, line }) => (
          <p key={id} data-from={from}>
            <Said line={line} />
          </p>
        ))}
        {doing === 'think' && (
          <p data-from="momo">
            <Dots />
          </p>
        )}
        <div ref={end} />
      </div>
      <Composer autoFocus />
    </section>
  );
}
