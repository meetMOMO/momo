import { useEffect, useRef } from 'react';
import type { Line } from '../chat/lines';
import { useMomo } from '../chat/momo-context';

// What the cat says when this part of the page comes up, once per visit.
export function useRemark<T extends Element>(line: Line) {
  const { say } = useMomo();
  const target = useRef<T>(null);
  const now = useRef(line);
  now.current = line;
  useEffect(() => {
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        watch.disconnect();
        say(now.current, true);
      },
      { rootMargin: '-55% 0px -30% 0px' }
    );
    watch.observe(target.current!);
    return () => watch.disconnect();
  }, [say]);
  return target;
}
