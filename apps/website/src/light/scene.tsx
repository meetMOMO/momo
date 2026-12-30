import { useEffect, useRef, type ReactNode } from 'react';
import { type Light, lights, Room } from './room';

// A part of the page that is a room with a window. The element with `data-stage` in it is
// where the cat sits. Rooms without the cat mark with `data-view` how large and where a cat would be.
export function Scene({
  light,
  className,
  children,
  as: Tag = 'section',
  ...rest
}: {
  light: keyof typeof lights;
  className: string;
  children: ReactNode;
  as?: 'section' | 'div';
  id?: string;
  'aria-labelledby'?: string;
}) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const box = section.current!;
    const stage = box.querySelector<HTMLElement>('[data-stage], [data-view]')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let room: Room;
    try {
      room = new Room(canvas.current!, lights[light]);
    } catch {
      // Without WebGL the section keeps its plain background.
      canvas.current!.hidden = true;
      return;
    }
    let frame = 0;
    let last = 0;
    // The sun comes out once, when the room is first seen.
    let risen = 0;
    function step(at: number) {
      // Only leaves move.
      frame = risen >= 1 && (still.matches || !(lights[light] as Light).twig) ? 0 : requestAnimationFrame(step);
      if (at - last < 40) return;
      if (last) risen = still.matches ? 1 : Math.min(1, risen + Math.min(0.1, (at - last) / 1000) / 1.1);
      last = at;
      room.draw(still.matches ? 0 : at / 1000, risen * risen * (3 - 2 * risen));
    }
    const measure = () => {
      const [a, b] = [canvas.current!.getBoundingClientRect(), stage.getBoundingClientRect()];
      room.size(a.width, a.height, {
        x: b.left - a.left + b.width / 2,
        y: b.top - a.top + b.height / 2,
        side: b.width
      });
      room.draw(last / 1000);
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    resize.observe(stage);
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      last = 0;
      if (entry?.isIntersecting) frame = requestAnimationFrame(step);
    });
    seen.observe(box);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      seen.disconnect();
    };
  }, [light]);
  return (
    <Tag ref={section as never} className={`scene ${className}`} data-light={light} {...rest}>
      <canvas ref={canvas} className="light" aria-hidden="true" />
      {children}
    </Tag>
  );
}
