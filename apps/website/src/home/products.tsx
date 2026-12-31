import { useState } from 'react';
import { Link } from 'react-router';
import { Measure } from '../pencil';
import { picture } from '../pictures';

const faces = ['hello', 'hm', 'wink'];
const screens = [
  { id: 'round', name: 'MOMO 圆屏版', inches: '1.75', about: '圆圆一张脸，摆在键盘旁边正好。', first: 0 },
  { id: 'wide', name: 'MOMO 方屏版', inches: '2.06', about: '屏幕宽一点，翻白眼的余地也大一点。', first: 2 }
] as const;
// Six poses, and what it says it is doing.
const poses = ['坐班', '开会', '请假', '下班', '加班', '午休'];
// The widths of the pictures. All six are the same cat, so they are shown at one scale.
const widths = [557, 692, 536, 596, 542, 644];
const all = widths.reduce((sum, width) => sum + width);

export function Products() {
  return (
    <>
      <div className="duo">
        <div data-view className="view" />
        {screens.map(screen => (
          <Device key={screen.id} {...screen} />
        ))}
      </div>
      <div className="wrap figurine">
        <div>
          <h3>MOMO 经典摆件</h3>
          <p>没有屏幕，也不用充电。六种姿势，它说都是在上班。</p>
        </div>
        <ul className="poses" tabIndex={0} aria-label="六种姿势">
          {poses.map((name, i) => (
            <li key={name} style={{ width: `${(widths[i]! / all) * 100}%` }}>
              <img src={picture(`products/pose-${i + 1}`)} alt="" loading="lazy" />
              <span className="hand">{name}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function Device({ id, name, inches, about, first }: (typeof screens)[number]) {
  const [face, setFace] = useState<number>(first);
  return (
    <article className={`device ${id}`}>
      <button type="button" className="face" aria-label={`${name}，换个表情`} onClick={() => setFace((face + 1) % 3)}>
        {/* All three are there, so that a change does not flash. */}
        {faces.map((name, i) => (
          <img
            key={name}
            src={picture(`products/${id}-${name}`)}
            alt=""
            width={1000}
            height={1000}
            data-on={i === face || undefined}
          />
        ))}
        <Measure of={id} inches={inches} />
      </button>
      <div className="about">
        <h3>{name}</h3>
        <p>
          {about}
          <span className="sr-only">屏幕 {inches} 英寸。</span>
        </p>
        <Link to={`/custom?screen=${id}`}>用这款定制</Link>
      </div>
    </article>
  );
}
