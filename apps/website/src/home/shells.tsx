import { useState } from 'react';
import { picture } from '../pictures';

const angles = { hero: '斜前方', front: '正面', side: '侧面', back: '背面', open: '取下前盖' };
type Angle = keyof typeof angles;
const coats: { id: string; name: string; angles: Angle[] }[] = [
  { id: 'sunny', name: '橘猫', angles: ['hero', 'front', 'back'] },
  { id: 'nori', name: '美短', angles: ['hero', 'front', 'side', 'back'] },
  { id: 'dot', name: '三花', angles: ['hero', 'front', 'back'] }
];
const band: Angle[] = ['hero', 'front', 'side', 'back', 'open'];

// It is night here: the watch comes off. All three coats stand on the desk, the picked one in the light of the lamp.
export function Coats() {
  const [coat, setCoat] = useState(coats[1]!);
  const [angle, setAngle] = useState<Angle>('hero');
  return (
    <div className="coats">
      <div className="trio" data-lit={coats.indexOf(coat)}>
        <span className="lamp" aria-hidden="true" />
        {coats.map(item => {
          const seen = item.angles.includes(angle) ? angle : 'hero';
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={item === coat}
              onClick={() => {
                setCoat(item);
                if (!item.angles.includes(angle)) setAngle('hero');
              }}
            >
              <img src={picture(`shells/${item.id}-${seen}`)} alt="" width={1000} height={1000} loading="lazy" />
              <span>{item.name}</span>
            </button>
          );
        })}
      </div>
      <div className="wrap coats-words">
        <h3>角色外壳</h3>
        <p>三种花色，同一个坐姿。换只猫，不用换手表。</p>
        <Angles list={coat.angles} now={angle} choose={setAngle} />
      </div>
    </div>
  );
}

export function Band() {
  const [angle, setAngle] = useState<Angle>('hero');
  return (
    <article className="wrap band">
      <div>
        <h3>海苔免拆表带款</h3>
        <p>解开表扣就行。表带绕到脑后，合上磁吸前盖。按 Series 9 41 mm 设计。</p>
        <Angles list={band} now={angle} choose={setAngle} />
      </div>
      <div className="band-view">
        <span className="lamp" aria-hidden="true" />
        {band.map(item => (
          <img
            key={item}
            src={picture(`shells/band-${item}`)}
            alt={item === angle ? `海苔免拆表带款，${angles[item]}` : ''}
            data-on={item === angle || undefined}
            width={1100}
            height={1100}
            loading="lazy"
          />
        ))}
      </div>
    </article>
  );
}

// And this is the next morning.
export function Stretch() {
  return (
    <figure className="stretch">
      <img
        src={picture('shells/stretch')}
        alt="一只伸懒腰的美短，背上托着 Apple Watch"
        width={1536}
        height={1024}
        loading="lazy"
      />
      <figcaption className="wrap">
        <h3>伸懒腰表座</h3>
        <p>早上它把两只前爪伸到桌沿，背上刚好托着你的手表。</p>
      </figcaption>
    </figure>
  );
}

function Angles({ list, now, choose }: { list: Angle[]; now: Angle; choose: (angle: Angle) => void }) {
  return (
    <div className="switch" role="group" aria-label="换个角度">
      {list.map(angle => (
        <button key={angle} type="button" aria-pressed={angle === now} onClick={() => choose(angle)}>
          {angles[angle]}
        </button>
      ))}
    </div>
  );
}
