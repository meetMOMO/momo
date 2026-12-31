import { useState } from 'react';
import { Ring } from '../pencil';
import { picture } from '../pictures';

const moods = [
  '哦，是你呀。',
  '想我啦？',
  '小鱼干，给我的？',
  '忙死了，睡了两觉。',
  '你看不见我。',
  '那你就坐这儿吧。'
];
const states = [
  { id: 'bowl', name: '猫碗' },
  { id: 'charger', name: '露出充电盘' },
  { id: 'watch', name: '放上手表' }
];

export function Dock() {
  return (
    <figure className="dock">
      <div data-view className="view" />
      <img
        src={picture('scenes/dock')}
        alt="MOMO 趴在纸箱里，看着旁边 Apple Watch 上的小老鼠"
        width={1330}
        height={1044}
        loading="lazy"
      />
      <figcaption>
        <h3>纸箱猫守着小老鼠</h3>
        <p>你戴走手表，它还趴在箱沿上，盯着小老鼠刚才坐过的地方。</p>
      </figcaption>
    </figure>
  );
}

// Six photographs of the same cat: a contact sheet, with a grease pencil round the one that was picked.
export function Contact() {
  const [mood, setMood] = useState(0);
  return (
    <div className="contact">
      <div className="sheet" role="group" aria-label="挑一张">
        {moods.map((words, i) => (
          <button key={words} type="button" aria-pressed={i === mood} aria-label={words} onClick={() => setMood(i)}>
            <img src={picture(`scenes/box-${i + 1}`)} alt="" width={496} height={496} loading="lazy" />
            {i === mood && <Ring />}
          </button>
        ))}
      </div>
      <figure className="print">
        <img key={mood} src={picture(`scenes/box-${mood + 1}`)} alt="" width={496} height={496} loading="lazy" />
        <figcaption className="hand" aria-live="polite">
          {moods[mood]}
        </figcaption>
      </figure>
      <div className="contact-words">
        <h3>纸箱里的 MOMO</h3>
        <p>拍了六张，它说没有一张像它。你来挑。</p>
      </div>
    </div>
  );
}

export function Tree() {
  const [state, setState] = useState('watch');
  return (
    <figure className="tree">
      <div className="tree-views">
        {states.map(({ id }) => (
          <img
            key={id}
            src={picture(`scenes/tree-${id}`)}
            alt={id === state ? 'MOMO 趴在猫爬架顶层，下面是一只绿色猫碗' : ''}
            data-on={id === state || undefined}
            width={740}
            height={710}
            loading="lazy"
          />
        ))}
      </div>
      <figcaption>
        <h3>楼上打盹，楼下充电</h3>
        <p>猫碗里藏着磁吸充电盘。手表放上去，它也有一张脸。</p>
        <div className="switch" role="group" aria-label="切换猫爬架的状态">
          {states.map(({ id, name }) => (
            <button key={id} type="button" aria-pressed={id === state} onClick={() => setState(id)}>
              {name}
            </button>
          ))}
        </div>
      </figcaption>
    </figure>
  );
}
