import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Wordmark } from './marks';

export const parts = [
  { id: 'products', short: '精选产品' },
  { id: 'wardrobe', short: 'MOMO 衣橱' },
  { id: 'friends', short: '动物伙伴' },
  { id: 'scenes', short: '桌面场景' },
  { id: 'shells', short: '表座与外壳' }
];

export function Header() {
  const { pathname } = useLocation();
  const [here, setHere] = useState<string>();
  useEffect(() => {
    setHere(undefined);
    const watch = new IntersectionObserver(
      entries => {
        for (const { target, isIntersecting } of entries)
          if (isIntersecting) setHere(target.id);
          else setHere(old => (old === target.id ? undefined : old));
      },
      { rootMargin: '-45% 0px -54% 0px' }
    );
    for (const { id } of parts) {
      const part = document.getElementById(id);
      if (part) watch.observe(part);
    }
    return () => watch.disconnect();
  }, [pathname]);
  // Over the first screen it has no ground of its own, and at night it is light on dark.
  const [solid, setSolid] = useState(false);
  const [night, setNight] = useState(false);
  useEffect(() => {
    const look = () => {
      setSolid(scrollY > 70);
      setNight(
        [...document.querySelectorAll('[data-dark]')].some(part => {
          const { top, bottom } = part.getBoundingClientRect();
          return top < 34 && bottom > 34;
        })
      );
    };
    look();
    window.addEventListener('scroll', look, { passive: true });
    return () => window.removeEventListener('scroll', look);
  }, [pathname]);
  // On a phone the row of categories is wider than the screen.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = nav.current!;
    const link = row.querySelector<HTMLElement>('[aria-current]');
    row.scrollTo({ left: link ? link.offsetLeft - (row.clientWidth - link.offsetWidth) / 2 : 0, behavior: 'smooth' });
  }, [here]);
  return (
    <header className="bar" data-solid={solid || undefined} data-night={night || undefined}>
      <Link to="/" className="logo" aria-label="MOMO 首页">
        <Wordmark />
      </Link>
      <nav ref={nav} aria-label="产品分类">
        {parts.map(({ id, short }) => (
          <Link key={id} to={`/#${id}`} aria-current={here === id ? 'true' : undefined}>
            {short}
          </Link>
        ))}
      </nav>
      <Link to="/custom" className="to-custom" aria-current={pathname === '/custom' ? 'page' : undefined}>
        个人定制
      </Link>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap">
        <span className="foot-logo" role="img" aria-label="MOMO">
          <Wordmark />
        </span>
        <p>
          这里的产品都是开发中的概念设计，图片是渲染或效果图，还没开售。手表适配、充电和转头都要等实物验证。Apple Watch
          是 Apple Inc. 的商标，MOMO 与 Apple 没有合作关系。
        </p>
        <p className="foot-who">
          YEEVORM BV
          <a href="mailto:info@yeevorm.com">info@yeevorm.com</a>
          {/* A page of its own, not a route of this one. */}
          <a href="/install">安装圆屏固件 · Install firmware</a>
        </p>
      </div>
    </footer>
  );
}
