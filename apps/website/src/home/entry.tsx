import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { useMomo } from '../chat/momo-context';
import { Scene } from '../light/scene';
import { outlines, Outline } from '../outline';
import { Phrases } from '../pet/momo';
import { useRemark } from './remark';

// The last sunny place on the page is empty. A pencil line keeps it for whoever comes next.
export function Entry() {
  const words = useRemark<HTMLDivElement>({ text: '新来的？可以。纸箱还是我的。', tone: 'bright' });
  const { line } = useMomo();
  const [who, setWho] = useState(0);
  const spot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let timer: ReturnType<typeof setInterval>;
    const watch = new IntersectionObserver(([entry]) => {
      clearInterval(timer);
      if (entry?.isIntersecting) timer = setInterval(() => setWho(old => (old + 1) % outlines.length), 3600);
    });
    watch.observe(spot.current!);
    return () => {
      watch.disconnect();
      clearInterval(timer);
    };
  }, []);
  return (
    <Scene light="open" className="entry" id="entry" aria-labelledby="entry-title">
      <div className="entry-frame">
        <div className="entry-words" ref={words}>
          <h2 id="entry-title">
            这块太阳
            <br />
            还空着
          </h2>
          <p>给我们正面和背面两张照片。你家的猫、你家的狗，或者你自己画的角色，都可以坐到这儿来。</p>
          <Link className="button" to="/custom">
            开始个人定制 <ArrowRight size={20} strokeWidth={2} />
          </Link>
        </div>
        <div className="spot" ref={spot}>
          <Outline key={outlines[who]} of={outlines[who]!} label="你家那位" />
        </div>
        <div data-stage="entry" className="entry-stage" aria-hidden="true" />
        <p className="entry-says hand" aria-hidden="true">
          <Phrases of={line?.text ?? '新来的？可以。纸箱还是我的。'} />
        </p>
      </div>
    </Scene>
  );
}
