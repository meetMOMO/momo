import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Download } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useMomo } from '../chat/momo-context';
import { Scene } from '../light/scene';
import { Outline } from '../outline';
import { Phrases } from '../pet/momo';
import { picture } from '../pictures';
import '../hand/names.css';
import './custom.css';
import { Choice } from './choice';
import {
  editions,
  emptyOrder,
  firstWords,
  hasScreen,
  named,
  natures,
  photoProblem,
  screens,
  shownAs,
  subjects,
  summary,
  talks,
  type Order
} from './order';
import { Photo, type Side } from './photo';

const steps = ['形象', '照片', '版本', '性格', '清单'] as const;
type Step = (typeof steps)[number];

// The sunny place at the end of the homepage, still empty. With each step whoever will sit there gets clearer: first a
// pencil drawing, then two photos, then the thing itself, and at last it speaks.
export default function Custom() {
  const { say } = useMomo();
  const [search] = useSearchParams();
  const [order, setOrder] = useState<Order>(() => {
    const screen = screens.find(({ id }) => id === search.get('screen'))?.id;
    return screen ? { ...emptyOrder, screen } : emptyOrder;
  });
  const put = (change: Partial<Order>) => setOrder(old => ({ ...old, ...change }));
  const [step, setStep] = useState<Step>('形象');
  const at = steps.indexOf(step);
  const { photos, problem, choose } = usePhotos(say);
  useEffect(() => say({ text: '新来的坐那儿。纸箱是我的。', tone: 'warm' }), [say]);

  // The next question is read from its beginning, also by a screen reader. Not when the page opens.
  const question = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    question.current!.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);
  function go(next: Step) {
    moved.current = true;
    setStep(next);
  }

  const subject = named(subjects, order.subject);
  const list = summary(order, photos);
  const sketched = step === '形象';
  const made = at >= steps.indexOf('版本');
  return (
    <Scene light="custom" as="div" className="custom">
      <div className="custom-frame">
        <div className="place" data-step={at}>
          <div data-view className="custom-view" />
          {sketched && (
            <div className="sketch">
              <Outline key={order.subject} of={order.subject} label={order.name || '这里还空着'} />
            </div>
          )}
          {step === '照片' && (
            <div className="photos">
              <Photo side="front" subject={order.subject} url={photos.front} choose={choose} />
              <Photo side="back" subject={order.subject} url={photos.back} choose={choose} />
            </div>
          )}
          {made && (
            <figure className="made">
              <img
                key={shownAs(order)}
                src={picture(shownAs(order))}
                alt={`${named(editions, order.edition).name}的示意图`}
              />
              {photos.front && (
                <span className="pinned">
                  <img src={photos.front} alt="你选的正面照" />
                </span>
              )}
              {order.name && <figcaption className="hand">{order.name}</figcaption>}
            </figure>
          )}
          {step === '性格' && talks(order) && (
            <p className="its-words hand" key={order.nature} aria-live="polite">
              <Phrases of={firstWords(order)} />
            </p>
          )}
        </div>

        <form
          className="ask"
          onSubmit={event => {
            event.preventDefault();
            if (step !== '清单') go(steps[at + 1]!);
          }}
        >
          <h1>个人定制</h1>
          <ol className="steps">
            {steps.map(name => (
              <li key={name}>
                <button type="button" aria-current={name === step ? 'step' : undefined} onClick={() => go(name)}>
                  {name}
                </button>
              </li>
            ))}
          </ol>

          <div className="answer" key={step}>
            {step === '形象' && (
              <>
                <h2 ref={question} tabIndex={-1}>
                  想请谁来坐？
                </h2>
                <Choice
                  look="drawing"
                  legend="想请谁来坐"
                  list={subjects}
                  value={order.subject}
                  choose={subject => put({ subject })}
                  show={id => <Outline of={id} />}
                />
                <label className="field">
                  它叫什么
                  <input
                    value={order.name}
                    maxLength={12}
                    placeholder={subject.hint}
                    onChange={event => put({ name: event.target.value })}
                  />
                </label>
              </>
            )}
            {step === '照片' && (
              <>
                <h2 ref={question} tabIndex={-1}>
                  给我两张照片
                </h2>
                <p className="lead">正面一张，背面一张，要拍同一个。</p>
                <ul className="tips">
                  <li>从头到脚都在画面里，尾巴也算。</li>
                  <li>白天在窗边拍，花纹看得最清楚。</li>
                  <li>用 JPG、PNG 或 WebP，每张不超过 10 MB。</li>
                </ul>
                <p className={problem ? 'problem' : 'hint'} role={problem && 'alert'}>
                  {problem ?? '照片只留在你的浏览器里，不会上传。还没拍好也可以先往下走。'}
                </p>
              </>
            )}
            {step === '版本' && (
              <>
                <h2 ref={question} tabIndex={-1}>
                  做成哪一种？
                </h2>
                <Choice
                  look="row"
                  legend="做成哪一种"
                  list={editions}
                  value={order.edition}
                  choose={edition => put({ edition })}
                  show={id => <img src={picture(named(editions, id).picture)} alt="" />}
                />
                {hasScreen(order) && (
                  <Choice
                    look="word"
                    legend="脸用哪块屏幕"
                    titled
                    list={screens}
                    value={order.screen}
                    choose={screen => put({ screen })}
                  />
                )}
                <p className="hint">图片只示意版本，成品会照着你的照片设计。</p>
              </>
            )}
            {step === '性格' && (
              <>
                <h2 ref={question} tabIndex={-1}>
                  {talks(order) ? '它怎么开口？' : '还有什么要交代的？'}
                </h2>
                {talks(order) && (
                  <>
                    <Choice
                      look="line"
                      legend="它的性格"
                      list={natures}
                      value={order.nature}
                      choose={nature => put({ nature })}
                    />
                    <label className="field">
                      它怎么叫你
                      <input
                        value={order.callMe}
                        maxLength={8}
                        placeholder="例如：老板"
                        onChange={event => put({ callMe: event.target.value })}
                      />
                    </label>
                  </>
                )}
                <label className="field">
                  补充说明（选填）
                  <textarea
                    value={order.notes}
                    maxLength={300}
                    rows={2}
                    placeholder="花纹、衣服、口头禅，想到什么写什么"
                    onChange={event => put({ notes: event.target.value })}
                  />
                </label>
              </>
            )}
            {step === '清单' && (
              <div className="slip">
                <h2 ref={question} tabIndex={-1}>
                  {order.name ? `${order.name}的清单` : '设计清单'}
                </h2>
                <dl>
                  {list.map(([name, value]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                <button type="button" className="button" onClick={() => save(list)}>
                  保存设计清单 <Download size={20} strokeWidth={2} />
                </button>
                <p className="hint">现在还不能下单或报价。清单是一个文本文件，不含照片。</p>
              </div>
            )}
          </div>

          <div className="walk">
            {at > 0 && (
              <button type="button" className="back" onClick={() => go(steps[at - 1]!)}>
                <ArrowLeft size={18} strokeWidth={2} /> 上一步
              </button>
            )}
            {step !== '清单' && (
              <button type="submit" className="button">
                下一步 <ArrowRight size={20} strokeWidth={2} />
              </button>
            )}
          </div>
        </form>
      </div>
    </Scene>
  );
}

function usePhotos(say: ReturnType<typeof useMomo>['say']) {
  const [photos, setPhotos] = useState<Partial<Record<Side, string>>>({});
  const [problem, setProblem] = useState<string>();
  const held = useRef(photos);
  held.current = photos;
  useEffect(() => () => Object.values(held.current).forEach(url => URL.revokeObjectURL(url)), []);
  function choose(side: Side, file?: File) {
    const wrong = file && photoProblem(file);
    setProblem(wrong);
    if (wrong) return;
    const old = photos[side];
    if (old) URL.revokeObjectURL(old);
    setPhotos({ ...photos, [side]: file && URL.createObjectURL(file) });
    if (file) say({ text: side === 'front' ? '嗯，长得还行。背面呢？' : '尾巴拍到了，合格。', tone: 'bright' });
  }
  return { photos, problem, choose };
}

function save(list: [string, string][]) {
  const text = ['MOMO 个人定制设计清单', '', ...list.map(([name, value]) => `${name}：${value}`), ''].join('\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: 'MOMO 定制清单.txt' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
