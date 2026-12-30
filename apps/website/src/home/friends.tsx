import { useState } from 'react';
import { Phrases } from '../pet/momo';
import { picture } from '../pictures';

const friends = [
  {
    id: 'momo',
    name: 'MOMO',
    job: '纸箱质检员',
    kind: '美短，一只耳朵折着',
    bio: '嘴硬心软。新纸箱都要亲自试坐。你要是换了张桌子，隔天它准把箱子也挪过去。',
    quote: '我喜欢的是纸箱。你也在，纯属巧合。'
  },
  {
    id: 'nori',
    name: '海苔',
    job: '小鱼干试吃员',
    kind: '美短',
    bio: '袋子一响，它就知道这批小鱼干脆不脆。每批都要亲自试吃两次，偶尔三次。',
    quote: '再来一条，我确认一下。'
  },
  {
    id: 'ace',
    name: '艾斯',
    job: '网球教练',
    kind: '边牧',
    bio: '听到你说「等一下」，它就歪起脑袋。这只耐心的边牧早把球搁在你鞋边了。',
    quote: '「等一下」到了吗？'
  },
  {
    id: 'sunny',
    name: '小满',
    job: '阳光追踪员',
    kind: '橘猫',
    bio: '一觉一觉地画出了房间里的日照地图。几点钟阳光会挪到你的椅子上，它最清楚。',
    quote: '还剩十分钟太阳，快过来。'
  },
  {
    id: 'dot',
    name: '点点',
    job: '配色收藏家',
    kind: '三花猫',
    bio: '喜欢从你桌上找配色。今天它发现铅笔和自己的尾巴尖一样黑。',
    quote: '那支笔，跟我是一套的。'
  }
];

// One at a time gets the sun, the others are a list of names.
export function Friends() {
  const [id, setId] = useState('sunny');
  const friend = friends.find(item => item.id === id)!;
  return (
    <div className="staff">
      <ul className="names" aria-label="动物伙伴">
        {friends.map(item => {
          const on = item.id === id;
          return (
            <li key={item.id} data-on={on || undefined}>
              <button
                type="button"
                aria-expanded={on}
                aria-controls={`friend-${item.id}`}
                onClick={() => setId(item.id)}
              >
                <b>{item.name}</b>
                <span>{item.job}</span>
              </button>
              <div id={`friend-${item.id}`} className="story" inert={!on}>
                <div>
                  <p>{item.bio}</p>
                  <q className="hand">
                    <Phrases of={item.quote} />
                  </q>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <figure className="portrait">
        <div data-view className="view" />
        <img key={id} src={picture(`friends/${id}`)} alt={`${friend.name}，${friend.kind}`} />
      </figure>
    </div>
  );
}
