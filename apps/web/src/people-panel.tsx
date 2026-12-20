import { useState } from 'react';
import { useUiLanguage } from './i18n';
import { chatPath } from './chat-api';
import type {
  AboutMe as AboutView,
  MemoryProposal,
  PersonChange,
  PersonEdit,
  PersonRecord,
  RelationType,
  TraitCategory,
  TraitRecord
} from '@meetmomo/momo-contract';

// People and traits (MOMO-US-110, 111) on the memory page. Every edit names the revision the user saw.
const copy = {
  'zh-CN': {
    relations: {
      father: '爸爸',
      mother: '妈妈',
      partner: '伴侣',
      child: '孩子',
      sibling: '兄弟姐妹',
      grandparent: '祖辈',
      relative: '亲戚',
      friend: '朋友',
      ex: '前任',
      colleague: '同事',
      manager: '上司',
      report: '下属',
      classmate: '同学',
      teacher: '老师',
      roommate: '室友',
      neighbor: '邻居',
      pet: '宠物'
    } satisfies Record<RelationType, string>,
    categories: {
      routine: '作息',
      living: '生活方式',
      diet: '饮食口味',
      work_style: '工作学习方式'
    } satisfies Record<TraitCategory, string>,
    factNames: {
      city: '居住地',
      housing: '找房近况',
      name: '称呼',
      preference: '个人偏好',
      color: '喜欢的颜色',
      job: '求职近况'
    },
    personKind: '身边的人',
    aliasKind: '补充称呼',
    endKind: '关系变化',
    traitKind: '生活习惯',
    unnamed: '未命名',
    aliases: '称呼',
    ended: '已结束',
    uncertain: '超过半年没提到，暂不使用',
    sources: (list: number[]) => `来源消息 ${list.map(n => `#${n}`).join('、')}`,
    people: '身边的人',
    pets: '宠物',
    noPeople: '还没有确认过的人。开启后，它会在你提到家人、朋友或同事时提出候选，由你确认。',
    rename: '改名',
    addAlias: '添加称呼',
    removeAlias: (alias: string) => `移除称呼「${alias}」`,
    mergeInto: '合并到…',
    merge: '合并',
    end: '标记关系已结束',
    withdraw: '停用',
    forget: '删除这个人',
    forgetTrait: '删除这条习惯',
    save: '保存',
    endedChange: '关系已结束',
    about: '关于我',
    aboutHint: '这里汇总它对你的全部已确认了解，与导出文件一致。待确认的候选和收集中的线索不在这里。',
    aboutFacts: '资料',
    aboutEvents: '安排',
    aboutHabits: '交流习惯',
    aboutPeople: '身边的人',
    aboutTraits: '生活习惯',
    habitText: '分享日常时不以问题结尾',
    edit: '去修改',
    nothing: '暂时没有'
  },
  en: {
    relations: {
      father: 'father',
      mother: 'mother',
      partner: 'partner',
      child: 'child',
      sibling: 'sibling',
      grandparent: 'grandparent',
      relative: 'relative',
      friend: 'friend',
      ex: 'ex-partner',
      colleague: 'colleague',
      manager: 'manager',
      report: 'direct report',
      classmate: 'classmate',
      teacher: 'teacher',
      roommate: 'roommate',
      neighbor: 'neighbor',
      pet: 'pet'
    } satisfies Record<RelationType, string>,
    categories: {
      routine: 'Routine',
      living: 'Living situation',
      diet: 'Food',
      work_style: 'Work or study'
    } satisfies Record<TraitCategory, string>,
    factNames: {
      city: 'City',
      housing: 'Housing search',
      name: 'Name',
      preference: 'Personal preference',
      color: 'Favorite color',
      job: 'Job search'
    },
    personKind: 'Person',
    aliasKind: 'Another name',
    endKind: 'Relationship change',
    traitKind: 'Habit',
    unnamed: 'Unnamed',
    aliases: 'Also called',
    ended: 'Ended',
    uncertain: 'Not mentioned for six months, not used for now',
    sources: (list: number[]) => `Source messages ${list.map(n => `#${n}`).join(', ')}`,
    people: 'People in my life',
    pets: 'Pets',
    noPeople:
      'No confirmed people yet. When this is on, it suggests family, friends or colleagues you mention, and you decide.',
    rename: 'Rename',
    addAlias: 'Add a name',
    removeAlias: (alias: string) => `Remove “${alias}”`,
    mergeInto: 'Merge into…',
    merge: 'Merge',
    end: 'Mark relationship as ended',
    withdraw: 'Stop using',
    forget: 'Delete this person',
    forgetTrait: 'Delete this habit',
    save: 'Save',
    endedChange: 'relationship ended',
    about: 'About me',
    aboutHint:
      'Everything it knows about you and you confirmed, the same as in an export. Pending suggestions and clues it is still collecting are not shown.',
    aboutFacts: 'Details',
    aboutEvents: 'Plans',
    aboutHabits: 'Conversation habits',
    aboutPeople: 'People',
    aboutTraits: 'Habits',
    habitText: 'No question at the end when I share everyday moments',
    edit: 'Edit',
    nothing: 'Nothing yet'
  }
} as const;

type Text = (typeof copy)['zh-CN'] | (typeof copy)['en'];
export type CandidateAction = 'confirm' | 'reject' | 'edit' | 'end' | 'withdraw';

// One line for a person or trait proposal on the review list.
export function describeUnderstanding(c: MemoryProposal, text: Text) {
  if (c.kind === 'trait') {
    const t = c.proposal;
    return { kind: text.traitKind, describe: t ? `${text.categories[t.category]}：${t.value}` : '' };
  }
  if (c.kind !== 'person' || !c.proposal) return undefined;
  const p = c.proposal;
  if ('action' in p) {
    const who = `${p.name ?? text.unnamed}（${text.relations[p.relation]}）`;
    return p.action === 'alias'
      ? { kind: text.aliasKind, describe: `${who} · ${p.alias}` }
      : { kind: text.endKind, describe: `${who} · ${text.endedChange}` };
  }
  return {
    kind: text.personKind,
    describe: `${p.name ?? p.aliases[0] ?? text.unnamed}（${text.relations[p.relation]}）${p.aliases.length ? ` · ${text.aliases}：${p.aliases.join('、')}` : ''}`
  };
}
export const useUnderstandingText = () => copy[useUiLanguage()];

type Person = MemoryProposal & { kind: 'person'; proposal: PersonRecord };
export function PeopleSection({
  candidates,
  act,
  edit,
  forget
}: {
  candidates: MemoryProposal[];
  act: (c: MemoryProposal, action: CandidateAction) => void;
  edit: (id: string, body: PersonEdit) => void;
  forget: (key: 'people' | 'traits', item: string) => void;
}) {
  const text = useUnderstandingText();
  const people = candidates.filter(
    (c): c is Person =>
      c.kind === 'person' &&
      !c.subject_id &&
      (c.state === 'confirmed' || c.state === 'ended') &&
      !!c.proposal &&
      !('action' in c.proposal)
  );
  const traits = candidates.filter(
    (c): c is MemoryProposal & { kind: 'trait'; proposal: TraitRecord } =>
      c.kind === 'trait' && c.state === 'confirmed' && !!c.proposal
  );
  const humans = people.filter(p => p.proposal.relation !== 'pet');
  const pets = people.filter(p => p.proposal.relation === 'pet');
  return (
    <div className="people" id="memory-people">
      <h3>{text.people}</h3>
      {people.length === 0 && <p>{text.noPeople}</p>}
      {humans.map(p => (
        <PersonRow key={`${p.id}/${p.revision}`} p={p} others={humans} act={act} edit={edit} forget={forget} />
      ))}
      {pets.length > 0 && <h3>{text.pets}</h3>}
      {pets.map(p => (
        <PersonRow key={`${p.id}/${p.revision}`} p={p} others={pets} act={act} edit={edit} forget={forget} />
      ))}
      {traits.length > 0 && <h3 id="memory-traits">{text.aboutTraits}</h3>}
      {traits.map(c => (
        <div className="fact-row" key={c.id} data-candidate-state={c.state}>
          <div>
            <strong>
              {text.categories[c.proposal.category]} · {c.proposal.value}
            </strong>
            <p>
              {c.uncertain ? `${text.uncertain} · ` : ''}
              {text.sources(c.sources ?? [c.source_no])}
            </p>
            <a href={`${chatPath}/${c.conversation_id}`}>{text.sources([c.source_no])}</a>
          </div>
          <span className="flex gap-2">
            <button onClick={() => act(c, 'withdraw')}>{text.withdraw}</button>
            <button onClick={() => forget('traits', c.id)}>{text.forgetTrait}</button>
          </span>
        </div>
      ))}
    </div>
  );
}

function PersonRow({
  p,
  others,
  act,
  edit,
  forget
}: {
  p: Person;
  others: Person[];
  act: (c: MemoryProposal, action: CandidateAction) => void;
  edit: (id: string, body: PersonEdit) => void;
  forget: (key: 'people' | 'traits', item: string) => void;
}) {
  const text = useUnderstandingText();
  const [name, setName] = useState(p.proposal.name ?? '');
  const [alias, setAlias] = useState('');
  const [into, setInto] = useState('');
  const target = others.find(o => o.id === into);
  const label = (x: Person) =>
    `${x.proposal.name ?? x.proposal.aliases[0] ?? text.unnamed}（${text.relations[x.proposal.relation]}）`;
  return (
    <div className="fact-row" data-candidate-state={p.state} data-person={p.id}>
      <div>
        <strong>
          {label(p)}
          {p.state === 'ended' ? ` · ${text.ended}` : ''}
        </strong>
        <p>{text.sources(p.sources ?? [p.source_no])}</p>
        <span className="candidate-edit">
          <label>
            {text.rename} <input value={name} maxLength={20} onChange={e => setName(e.target.value)} />
          </label>
          {name.trim() && name.trim() !== p.proposal.name && (
            <button onClick={() => edit(p.id, { action: 'rename', revision: p.revision, name: name.trim() })}>
              {text.save}
            </button>
          )}
        </span>
        <span className="candidate-edit">
          {p.proposal.aliases.map(a => (
            <button
              key={a}
              aria-label={text.removeAlias(a)}
              onClick={() => edit(p.id, { action: 'remove_alias', revision: p.revision, alias: a })}
            >
              {a} ×
            </button>
          ))}
          <label>
            {text.addAlias} <input value={alias} maxLength={20} onChange={e => setAlias(e.target.value)} />
          </label>
          {alias.trim() && (
            <button onClick={() => edit(p.id, { action: 'add_alias', revision: p.revision, alias: alias.trim() })}>
              {text.save}
            </button>
          )}
        </span>
        {others.length > 1 && (
          <span className="candidate-edit">
            <select className="ui-select" aria-label={text.mergeInto} value={into} onChange={e => setInto(e.target.value)}>
              <option value="">{text.mergeInto}</option>
              {others
                .filter(o => o.id !== p.id)
                .map(o => (
                  <option key={o.id} value={o.id}>
                    {label(o)}
                  </option>
                ))}
            </select>
            {target && (
              <button
                onClick={() =>
                  edit(p.id, { action: 'merge', revision: p.revision, into: target.id, intoRevision: target.revision })
                }
              >
                {text.merge}
              </button>
            )}
          </span>
        )}
        <a href={`${chatPath}/${p.conversation_id}`}>{text.sources([p.source_no])}</a>
      </div>
      <span className="flex gap-2">
        {p.state === 'confirmed' && <button onClick={() => act(p, 'end')}>{text.end}</button>}
        {p.state === 'confirmed' && <button onClick={() => act(p, 'withdraw')}>{text.withdraw}</button>}
        <button onClick={() => forget('people', p.id)}>{text.forget}</button>
      </span>
    </div>
  );
}

// “About me”: the same confirmed view the export carries, by category, each with its sources and a link to the
// place where it is changed. It adds no storage and no editing of its own.
export function AboutMe({ about }: { about: AboutView }) {
  const text = useUnderstandingText();
  const group = (
    title: string,
    rows: { key: string; label: string; sources: number[]; note?: string }[],
    anchor: string
  ) => (
    <div>
      <h4>{title}</h4>
      {rows.length === 0 ? (
        <p>{text.nothing}</p>
      ) : (
        <ul>
          {rows.map(r => (
            <li key={r.key}>
              <details>
                <summary>
                  {r.label}
                  {r.note ? ` · ${r.note}` : ''}
                </summary>
                {text.sources(r.sources)} · <a href={anchor}>{text.edit}</a>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <section className="about-me" aria-label={text.about}>
      <h3>{text.about}</h3>
      <p>{text.aboutHint}</p>
      {group(
        text.aboutFacts,
        about.facts.map(f => ({
          key: `${f.key}/${f.value}`,
          label: `${text.factNames[f.key]}：${f.value ?? ''}`,
          sources: f.sources
        })),
        '#memory-facts'
      )}
      {group(
        text.aboutEvents,
        about.events.map(e => ({
          key: e.id,
          label: `${e.proposal?.date ?? ''} ${e.proposal?.title ?? ''}`,
          sources: e.sources
        })),
        '#memory-candidates'
      )}
      {group(
        text.aboutHabits,
        about.habits.map(h => ({ key: h.id, label: text.habitText, sources: h.sources })),
        '#memory-candidates'
      )}
      {group(
        text.aboutPeople,
        about.people.map(p => ({
          key: p.id,
          label: `${p.proposal?.name ?? p.proposal?.aliases[0] ?? text.unnamed}（${p.proposal ? text.relations[p.proposal.relation] : ''}）`,
          note: p.state === 'ended' ? text.ended : undefined,
          sources: p.sources
        })),
        '#memory-people'
      )}
      {group(
        text.aboutTraits,
        about.traits.map(t => ({
          key: t.id,
          label: t.proposal ? `${text.categories[t.proposal.category]}：${t.proposal.value}` : '',
          note: t.uncertain ? text.uncertain : undefined,
          sources: t.sources
        })),
        '#memory-traits'
      )}
    </section>
  );
}

export type { PersonChange };
