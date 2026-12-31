import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { CatView, Gaze } from './cat';
import model from './cat-lite.glb?url';
import { Hand } from './hand';
import { helloSeconds, lookOf, type PetState } from './moods';
import { talk } from './mouth';
import { shell } from './shell';

// The cat on the chat page and in its window on the desktop (MOMO-US-608). What a press on it does is up to the page. It
// can be dragged, and in the window a click beside it goes to whatever is behind.
export function Pet({
  state,
  player,
  ready,
  open,
  label,
  poke,
  carry
}: {
  state: PetState;
  // What the conversation is about is known. Before that a wave would be out of place.
  ready: boolean;
  // Where the reply is being read aloud.
  player?: HTMLAudioElement;
  open: boolean;
  label: string;
  // `at`: when the press began, in the time of its events.
  poke: (at: number, keyboard?: boolean) => void;
  // On the chat page: where the upper left corner of its square goes while it is dragged. There a press opens its menu.
  carry?: (left: number, top: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<CatView>(undefined);
  const [plain, setPlain] = useState(false);
  const now = useRef({ state, since: 0 });
  if (now.current.state.doing !== state.doing || now.current.state.tone !== state.tone)
    now.current = { state, since: 0 };
  const waved = useRef(0);
  const known = useRef(ready);
  known.current = ready;
  const pointer = useRef({ x: 0, y: 0, ago: Infinity });
  const [hand] = useState(() => new Hand());
  const wake = () => {
    if (now.current.state.doing === 'idle') now.current.since = Math.min(now.current.since, 60);
  };

  const talking = useRef<ReturnType<typeof talk>>(undefined);
  const speaking = state.doing === 'speak';
  useEffect(() => {
    if (!speaking) return;
    const mouth = (talking.current = talk(player));
    return () => {
      talking.current = undefined;
      mouth.stop();
    };
  }, [speaking, player]);

  useEffect(() => {
    const stage = canvas.current!;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let gone = false;
    let frame = 0;
    let last = 0;
    const resize = new ResizeObserver(() => {
      view.current?.size(stage.clientWidth);
      view.current?.draw();
    });
    function step(at: number) {
      frame = requestAnimationFrame(step);
      // It is on the screen all day. Thirty pictures a second are enough for a cat that sits.
      if (at - last < 30) return;
      const seconds = Math.min(0.1, (at - last) / 1000);
      last = at;
      now.current.since += seconds;
      pointer.current.ago += seconds;
      const { cat } = view.current!;
      const touch = hand.read(seconds, stage.getBoundingClientRect(), now.current.state.doing === 'idle');
      const { motion, face } = lookOf(now.current.state, now.current.since, touch.petted > 0);
      // One wave at the start, unless something sad stands above it.
      const greeting = known.current && waved.current < helloSeconds && !still.matches;
      if (greeting) waved.current = now.current.state.tone === 'gentle' ? helloSeconds : waved.current + seconds;
      const waving = greeting && waved.current < helloSeconds && now.current.state.doing === 'idle';
      cat.play(waving ? 'hello' : motion);
      const mouth = talking.current?.read(seconds);
      cat.update(seconds, face, mouth, gaze(motion === 'hold' && !waving), !still.matches, touch);
      view.current!.draw();
    }
    // Its eyes follow the pointer for a moment.
    function gaze(awake: boolean): Gaze | undefined {
      const { x, y, ago } = pointer.current;
      if (!awake || ago > 3) return;
      const box = stage.getBoundingClientRect();
      const clamp = (value: number) => Math.max(-1, Math.min(1, value));
      return {
        yaw: 14 * clamp((x - box.left - box.width / 2) / 240),
        pitch: -9 * clamp((y - box.top - box.height * 0.3) / 240),
        pull: 1
      };
    }
    // Three.js comes with it, and only this page needs that.
    import('./cat')
      .then(async ({ Cat, CatView }) => {
        const cat = await Cat.load(model);
        if (gone) return;
        view.current = new CatView(stage, cat, 'body');
        view.current.size(stage.clientWidth);
        resize.observe(stage);
        frame = requestAnimationFrame(step);
      })
      // No 3D in this browser, or the model did not arrive. The heart takes its place.
      .catch(() => !gone && setPlain(true));
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      view.current?.dispose();
      view.current = undefined;
    };
  }, [hand]);

  const hit = (x: number, y: number) => plain || !!view.current?.hit(x, y);
  // While text is being marked, the window has to keep the pointer.
  const held = useRef(false);
  useEffect(() => {
    let solid: boolean | undefined;
    function moved(x: number, y: number) {
      pointer.current = { x, y, ago: 0 };
      hand.moved(x, y, canvas.current!.getBoundingClientRect());
      wake();
      if (!shell) return;
      const at = document.elementFromPoint(x, y);
      const next = at?.closest('.pet') ? hit(x, y) : !!at?.closest(".chat-page > *, .overlay, [data-slot='toast']");
      if (next !== solid) shell.solid((solid = next));
    }
    const mouse = (event: MouseEvent) => {
      held.current = event.buttons > 0;
      if (!held.current) moved(event.clientX, event.clientY);
    };
    const outside = ({ detail }: WindowEventMap['momo-pointer']) => {
      if (held.current) return;
      if (detail) moved(detail.x, detail.y);
      else shell?.solid((solid = false));
    };
    const mouseEvents = ['mousemove', 'mousedown', 'mouseup'] as const;
    for (const name of mouseEvents) window.addEventListener(name, mouse);
    window.addEventListener('momo-pointer', outside);
    return () => {
      for (const name of mouseEvents) window.removeEventListener(name, mouse);
      window.removeEventListener('momo-pointer', outside);
    };
  }, [plain, hand]);

  // `left` and `top`: where in its square it is held.
  const press = useRef<{ at: number; x: number; y: number; left: number; top: number; carried?: true }>(undefined);
  function down(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !hit(event.clientX, event.clientY)) return;
    const box = event.currentTarget.getBoundingClientRect();
    press.current = {
      at: event.timeStamp,
      x: event.screenX,
      y: event.screenY,
      left: event.clientX - box.left,
      top: event.clientY - box.top
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function drag(event: PointerEvent<HTMLButtonElement>) {
    const start = press.current;
    if (!start || (!start.carried && Math.hypot(event.screenX - start.x, event.screenY - start.y) < 5)) return;
    if (carry) {
      start.carried = true;
      carry(event.clientX - start.left, event.clientY - start.top);
    }
    if (!shell) return;
    // From here on the window has the pointer, and the page never hears of the release.
    press.current = undefined;
    held.current = false;
    event.currentTarget.releasePointerCapture(event.pointerId);
    shell.grab();
  }
  function release() {
    if (press.current && !press.current.carried) poke(press.current.at);
    press.current = undefined;
  }
  return (
    <button
      type="button"
      className="pet"
      aria-label={label}
      aria-haspopup={carry && 'menu'}
      aria-expanded={open}
      data-doing={state.doing}
      data-tone={state.tone}
      onPointerDown={down}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={() => (press.current = undefined)}
      // Only from the keyboard. A pointer has to be on the cat, not just inside its square.
      onClick={event => event.detail === 0 && poke(event.timeStamp, true)}
      onContextMenu={event => {
        if (!(shell || carry) || !hit(event.clientX, event.clientY)) return;
        event.preventDefault();
        // A long press ends here too, and its release is not another press.
        press.current = undefined;
        if (shell) shell.menu();
        else poke(event.timeStamp);
      }}
    >
      <canvas ref={canvas} hidden={plain} />
      {plain && <img src="/momo.svg" alt="" draggable={false} />}
    </button>
  );
}
