import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { faces, looks } from './looks';
import { picture } from '../pictures';

// All of them stand on the desk in a row. The sun stays where it is: whoever stands in it is what MOMO wears today.
export function Wardrobe() {
  const [now, setNow] = useState(4);
  const [face, setFace] = useState<(typeof faces)[number]['id']>();
  const row = useRef<HTMLUListElement>(null);
  const middle = (item: HTMLElement) => item.offsetLeft + item.offsetWidth / 2 - row.current!.clientWidth / 2;
  const go = (to: number, behavior: ScrollBehavior = 'smooth') => {
    const item = row.current!.children[Math.max(0, Math.min(looks.length - 1, to))] as HTMLElement;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.current!.scrollTo({ left: middle(item), behavior: still ? 'instant' : behavior });
  };
  const place = useRef(now);
  useEffect(() => {
    const list = row.current!;
    go(place.current, 'instant');
    let frame = 0;
    const scrolled = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const step = (list.children[1] as HTMLElement).offsetLeft - (list.children[0] as HTMLElement).offsetLeft;
        const next = Math.max(0, Math.min(looks.length - 1, Math.round(list.scrollLeft / step)));
        if (next === place.current) return;
        place.current = next;
        setNow(next);
        // Each picture comes with a face that suits the outfit.
        setFace(undefined);
      });
    };
    list.addEventListener('scroll', scrolled, { passive: true });
    let width = innerWidth;
    const resized = () => {
      if (width !== innerWidth) go(place.current, 'instant');
      width = innerWidth;
    };
    window.addEventListener('resize', resized);
    return () => {
      cancelAnimationFrame(frame);
      list.removeEventListener('scroll', scrolled);
      window.removeEventListener('resize', resized);
    };
  }, []);
  const look = looks[now]!;
  return (
    <>
      <div className="parade">
        <div data-view className="view" />
        <ul ref={row} aria-label="套装">
          {looks.map((item, i) => {
            const [x, y, radius] = item.screen;
            const place = {
              '--x': `${(x / 900) * 100}%`,
              '--y': `${(y / 1072) * 100}%`,
              '--r': `${(radius / 900) * 200}%`
            };
            return (
              <li key={item.id} data-on={i === now || undefined}>
                <button type="button" aria-pressed={i === now} aria-label={item.name} onClick={() => go(i)}>
                  <img
                    src={picture(`looks/${item.id}`)}
                    alt=""
                    width={900}
                    height={1072}
                    loading={Math.abs(i - 4) < 3 ? 'eager' : 'lazy'}
                  />
                  {i === now && face && (
                    <img
                      className="new-face"
                      src={picture(`looks/face-${face}`)}
                      alt=""
                      style={place as CSSProperties}
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="wrap worn">
        <div className="turns">
          <button type="button" aria-label="上一套" disabled={now === 0} onClick={() => go(now - 1)}>
            <ArrowLeft size={22} strokeWidth={1.8} />
          </button>
          <button type="button" aria-label="下一套" disabled={now === looks.length - 1} onClick={() => go(now + 1)}>
            <ArrowRight size={22} strokeWidth={1.8} />
          </button>
        </div>
        <div className="worn-name" aria-live="polite">
          <h3>{look.name}</h3>
          <p className="hand">{look.quote}</p>
        </div>
        <div className="faces" role="group" aria-label="换表情">
          {faces.map(({ id, name }) => (
            <button
              key={name}
              type="button"
              aria-pressed={id === face}
              aria-label={name}
              title={name}
              onClick={() => setFace(id)}
            >
              <img src={picture(`looks/face-${id ?? 'own'}`)} alt="" />
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
