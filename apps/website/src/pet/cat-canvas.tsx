import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Gaze } from '../../../web/src/pet/cat';
import { Hand } from '../../../web/src/pet/hand';
import { helloSeconds, lookOf, type PetState } from '../../../web/src/pet/moods';
import { talk } from '../../../web/src/pet/mouth';
import model from './cat-studio.glb?url';
import type { Light } from '../light/room';
import type { CatStage } from './stage';

// Where it sits on the page: the element that keeps its place free, the room around that, and the light in there.
export type Seat = { place: HTMLElement; room: HTMLElement; light: Light };

// The cat of the chat page and the desktop (MOMO-US-608) with the same moods, but its finest model, lit like in a studio.
// It also turns around when it is dragged, because on a shop page people want to see its back.
export function CatCanvas({
  state,
  seat,
  label,
  poke
}: {
  state: PetState;
  // Nothing: it is on its own, in the corner.
  seat?: Seat;
  label: string;
  poke: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<CatStage>(undefined);
  const [plain, setPlain] = useState(false);
  const [ready, setReady] = useState(false);
  const now = useRef({ state, since: 0 });
  if (now.current.state.doing !== state.doing || now.current.state.tone !== state.tone)
    now.current = { state, since: 0 };
  const pointer = useRef({ x: 0, y: 0, ago: Infinity });
  const turn = useRef({ angle: 0, held: false });
  const [hand] = useState(() => new Hand());

  const seated = useRef(seat);
  const fit = useRef<() => void>(undefined);
  useEffect(() => {
    seated.current = seat;
    fit.current?.();
    if (!seat) return;
    // The place moves when the words next to it grow.
    const moved = new ResizeObserver(() => fit.current?.());
    moved.observe(seat.room);
    moved.observe(seat.place);
    return () => moved.disconnect();
  }, [seat]);

  const talking = useRef<ReturnType<typeof talk>>(undefined);
  const speaking = state.doing === 'speak';
  useEffect(() => {
    if (!speaking) return;
    const mouth = (talking.current = talk());
    return () => {
      talking.current = undefined;
      mouth.stop();
    };
  }, [speaking]);

  useEffect(() => {
    const stage = canvas.current!;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let gone = false;
    let frame = 0;
    let last = 0;
    let waved = 0;
    fit.current = () => {
      if (!view.current || !stage.clientWidth) return;
      const { current: seat } = seated;
      if (seat) {
        const room = seat.room.getBoundingClientRect();
        const place = seat.place.getBoundingClientRect();
        const [left, top] = [place.left - room.left, place.top - room.top];
        view.current.place({
          room: { width: room.width, height: room.height },
          // Not from its rectangle: during a jump that is somewhere else.
          left: left + stage.offsetLeft,
          top: top + stage.offsetTop,
          view: { x: left + place.width / 2, y: top + place.height / 2, side: place.width },
          light: seat.light
        });
      } else view.current.place();
      view.current.size(stage.clientWidth, stage.clientHeight);
      view.current.draw();
    };
    const resize = new ResizeObserver(() => fit.current?.());
    function gaze(awake: boolean): Gaze | undefined {
      const { x, y, ago } = pointer.current;
      if (!awake || ago > 3) return;
      const box = stage.parentElement!.getBoundingClientRect();
      const clamp = (value: number) => Math.max(-1, Math.min(1, value));
      return {
        yaw: 14 * clamp((x - box.left - box.width / 2) / 420),
        pitch: -9 * clamp((y - box.top - box.height * 0.3) / 420),
        pull: 1
      };
    }
    function step(at: number) {
      frame = requestAnimationFrame(step);
      if (at - last < 30) return;
      const seconds = Math.min(0.1, (at - last) / 1000);
      last = at;
      now.current.since += seconds;
      pointer.current.ago += seconds;
      const { cat } = view.current!;
      const free = now.current.state.doing === 'idle';
      const touch = hand.read(seconds, stage.parentElement!.getBoundingClientRect(), free);
      // A hand on its head wakes it, and not for that moment alone.
      if (touch.petted) now.current.since = Math.min(now.current.since, 60);
      const { motion, face } = lookOf(now.current.state, now.current.since, touch.petted > 0);
      const waving = waved < helloSeconds && !still.matches && now.current.state.doing === 'idle';
      if (waving) waved += seconds;
      cat.play(waving ? 'hello' : motion);
      const mouth = talking.current?.read(seconds);
      cat.update(seconds, face, mouth, gaze(motion === 'hold' && !waving), !still.matches, touch);
      const { current: spin } = turn;
      // Let go, it comes back the short way round.
      if (!spin.held) {
        const rest = Math.round(spin.angle / (2 * Math.PI)) * 2 * Math.PI;
        spin.angle += (rest - spin.angle) * (still.matches ? 1 : 1 - Math.exp(-seconds * 5));
      }
      cat.scene.rotation.y = spin.angle;
      view.current!.draw();
    }
    // Three.js comes with it. The page is readable before that.
    Promise.all([import('../../../web/src/pet/cat'), import('./stage')])
      .then(async ([{ Cat }, { CatStage }]) => {
        const cat = await Cat.load(model);
        if (gone) return;
        view.current = new CatStage(stage, cat, { ink: 0x4a3a30, strength: 0.6 });
        fit.current?.();
        resize.observe(stage);
        frame = requestAnimationFrame(step);
        setReady(true);
      })
      // No 3D in this browser, or the model did not arrive.
      .catch(() => !gone && setPlain(true));
    const moved = ({ clientX: x, clientY: y, buttons }: MouseEvent) => {
      pointer.current = { x, y, ago: 0 };
      // With a button down it is turned around.
      if (buttons) hand.away();
      else hand.moved(x, y, stage.parentElement!.getBoundingClientRect());
    };
    window.addEventListener('mousemove', moved);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      window.removeEventListener('mousemove', moved);
      resize.disconnect();
      view.current?.dispose();
      view.current = undefined;
    };
  }, [hand]);

  const press = useRef<{ x: number; angle: number; moved?: true }>(undefined);
  function down(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    press.current = { x: event.clientX, angle: turn.current.angle };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function drag(event: PointerEvent<HTMLButtonElement>) {
    const start = press.current;
    if (!start || (!start.moved && Math.abs(event.clientX - start.x) < 6)) return;
    start.moved = true;
    turn.current = { angle: start.angle + ((event.clientX - start.x) / 220) * Math.PI, held: true };
  }
  function release(event: PointerEvent) {
    turn.current.held = false;
    if (press.current && !press.current.moved && event.type === 'pointerup') poke();
    press.current = undefined;
  }
  return (
    <>
      <canvas ref={canvas} hidden={plain} data-ready={ready || undefined} aria-hidden="true" />
      {plain && <img className="plain-cat" src="/momo-icon.svg" alt="" draggable={false} />}
      <button
        type="button"
        className="cat-touch"
        aria-label={label}
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onClick={event => event.detail === 0 && poke()}
      />
    </>
  );
}
