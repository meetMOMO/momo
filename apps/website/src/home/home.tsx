import type { ReactNode } from 'react';
import { Scene } from '../light/scene';
import { Entry } from './entry';
import { Friends } from './friends';
import { Hero } from './hero';
import { Products } from './products';
import { useRemark } from './remark';
import { Contact, Dock, Tree } from './scenes';
import { Band, Coats, Stretch } from './shells';
import { Wardrobe } from './wardrobe';

// One day on the desk, from the first sun to the lamp and on to the next morning. Yellow is only ever light.
export function Home() {
  return (
    <>
      <Hero />
      <Scene light="products" id="products" className="products" aria-labelledby="products-title">
        <Head id="products" title="精选产品" line="两款都是我。选哪款，看你桌子。">
          圆屏和方屏，长着同一张脸。点它的脸，换个表情。
        </Head>
        <Products />
      </Scene>
      <Scene light="wardrobe" id="wardrobe" className="wardrobe" aria-labelledby="wardrobe-title">
        <Head id="wardrobe" title="MOMO 衣橱" line="又要换衣服？行吧，快点。">
          二十套，排好队，轮流站到太阳里。
        </Head>
        <Wardrobe />
      </Scene>
      <Scene light="friends" id="friends" className="friends" aria-labelledby="friends-title">
        <div className="wrap">
          <Head id="friends" title="动物伙伴" line="这些是我同事。我是资历最老的。">
            每只都有正经工作。
          </Head>
          <Friends />
        </div>
      </Scene>
      <section id="scenes" className="scenes" aria-labelledby="scenes-title">
        <Scene light="scenes" className="late" as="div">
          <Head id="scenes" title="桌面场景" line="我喜欢的是纸箱。你也在，纯属巧合。">
            键盘边、书架上、纸箱里，它总有办法坐下。
          </Head>
          <Dock />
        </Scene>
        <div className="wrap">
          <Contact />
          <Tree />
        </div>
        <div className="dusk" aria-hidden="true" />
      </section>
      <section id="shells" className="shells" aria-labelledby="shells-title">
        <div className="night" data-dark>
          <Head id="shells" title="Apple Watch 表座与外壳" line="手表给我。你也歇会儿吧。">
            天黑了。摘下手表，横着放进去，屏幕就成了脸。
          </Head>
          <Coats />
          <Band />
        </div>
        <Stretch />
      </section>
      <Entry />
    </>
  );
}

// `line`: what the cat in the corner says when this part comes up.
function Head({ id, title, line, children }: { id: string; title: string; line: string; children: ReactNode }) {
  const head = useRemark<HTMLDivElement>({ text: line, tone: 'warm' });
  return (
    <div ref={head} className="head wrap">
      <h2 id={`${id}-title`}>{title}</h2>
      <p>{children}</p>
    </div>
  );
}
