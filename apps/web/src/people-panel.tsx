import { useState } from 'react';
import { Link } from 'react-router';
import { describeUnderstanding, peopleCopy } from '@meetmomo/momo-wording';
import { useUiLanguage } from './i18n';
import { chatPath } from './chat-api';
import type {
  AboutMe as AboutView,
  MemoryProposal,
  PersonChange,
  PersonEdit,
  PersonRecord,
  TraitRecord
} from '@meetmomo/momo-contract';

// People and traits (MOMO-US-110, 111) on the memory page. Every edit names the revision the user saw.
export { peopleCopy, describeUnderstanding };

export type CandidateAction = 'confirm' | 'reject' | 'edit' | 'end' | 'withdraw';

export const useUnderstandingText = () => peopleCopy[useUiLanguage()];

// To the conversation something was said in. A plain link would load the page again and lose what is not sent yet
// (MOMO-US-014). The panel closes when one is followed.
export function SourceLink({ conversation }: { conversation: string }) {
  return (
    <Link data-source to={`${chatPath}/${conversation}`}>
      {useUnderstandingText().viewConversation}
    </Link>
  );
}

type Person = MemoryProposal & { kind: 'person'; proposal: PersonRecord };
export function PeopleSection({
  candidates,
  act,
  edit,
  forget,
  speakerBindings = []
}: {
  candidates: MemoryProposal[];
  act: (c: MemoryProposal, action: CandidateAction) => void;
  edit: (id: string, body: PersonEdit) => void;
  forget: (key: 'people' | 'traits', item: string) => void;
  speakerBindings?: string[];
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
  const voiceBindings = new Set(speakerBindings);
  return (
    <div className="people" id="memory-people">
      <h3>{text.people}</h3>
      {people.length === 0 && <p>{text.noPeople}</p>}
      {people.length > 0 && (
        <div className="relationship-graph" aria-label={text.graph}>
          <strong>{text.graph}</strong>
          <div className="relationship-graph-center">{text.me}</div>
          <div className="relationship-graph-links">
            {people.map(p => (
              <a className="relationship-graph-node" key={`graph-${p.id}`} href={`#person-${p.id}`}>
                <strong>{p.proposal.name ?? p.proposal.aliases[0] ?? text.unnamed}</strong>
                <span>{text.relations[p.proposal.relation]}</span>
              </a>
            ))}
          </div>
        </div>
      )}
      {humans.map(p => (
        <PersonRow
          key={`${p.id}/${p.revision}`}
          p={p}
          others={humans}
          act={act}
          edit={edit}
          forget={forget}
          voiceBound={voiceBindings.has(p.id)}
        />
      ))}
      {pets.length > 0 && <h3>{text.pets}</h3>}
      {pets.map(p => (
        <PersonRow
          key={`${p.id}/${p.revision}`}
          p={p}
          others={pets}
          act={act}
          edit={edit}
          forget={forget}
          voiceBound={voiceBindings.has(p.id)}
        />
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
          </div>
          <div className="record-actions">
            <SourceLink conversation={c.conversation_id} />
            <div>
              <button onClick={() => act(c, 'withdraw')}>{text.withdraw}</button>
              <button className="forget" onClick={() => forget('traits', c.id)}>
                {text.forgetTrait}
              </button>
            </div>
          </div>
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
  forget,
  voiceBound
}: {
  p: Person;
  others: Person[];
  act: (c: MemoryProposal, action: CandidateAction) => void;
  edit: (id: string, body: PersonEdit) => void;
  forget: (key: 'people' | 'traits', item: string) => void;
  voiceBound: boolean;
}) {
  const text = useUnderstandingText();
  const [name, setName] = useState(p.proposal.name ?? '');
  const [alias, setAlias] = useState('');
  const [favoriteColor, setFavoriteColor] = useState(p.proposal.profile?.favoriteColor ?? '');
  const [into, setInto] = useState('');
  // Somebody added by hand has no messages (source 0). Who was noted keeps theirs, so only the other way round.
  const targets = others.filter(o => o.id !== p.id && (!p.source_no || o.source_no));
  const target = targets.find(o => o.id === into);
  const label = (x: Person) =>
    `${x.proposal.name ?? x.proposal.aliases[0] ?? text.unnamed}（${text.relations[x.proposal.relation]}）`;
  return (
    <div className="fact-row" id={`person-${p.id}`} data-candidate-state={p.state} data-person={p.id}>
      <div>
        <strong>
          {label(p)}
          {p.state === 'ended' ? ` · ${text.ended}` : ''}
          {voiceBound ? ` · ${text.localVoiceBound}` : ''}
        </strong>
        <p>{p.sources?.length ? text.sources(p.sources) : text.manualSource}</p>
        <div className="person-profile" aria-label={text.profile}>
          <strong>{text.profile}</strong>
          <span>
            {text.personName} · {p.proposal.name ?? text.noProfile}
          </span>
          <span>
            {text.favoriteColor} · {p.proposal.profile?.favoriteColor ?? text.noProfile}
          </span>
        </div>
        {p.proposal.aliases.length > 0 && (
          <div className="person-aliases" aria-label={text.aliases}>
            <span className="person-alias-label">{text.aliases}</span>
            {p.proposal.aliases.map(a => (
              <button
                key={a}
                aria-label={text.removeAlias(a)}
                onClick={() => edit(p.id, { action: 'remove_alias', revision: p.revision, alias: a })}
              >
                {a} ×
              </button>
            ))}
          </div>
        )}
        <div className="candidate-edit">
          <label>
            {text.rename} <input value={name} maxLength={20} onChange={e => setName(e.target.value)} />
          </label>
          {name.trim() && name.trim() !== p.proposal.name && (
            <button onClick={() => edit(p.id, { action: 'rename', revision: p.revision, name: name.trim() })}>
              {text.save}
            </button>
          )}
        </div>
        <div className="candidate-edit">
          <label>
            {text.addAlias} <input value={alias} maxLength={20} onChange={e => setAlias(e.target.value)} />
          </label>
          {alias.trim() && (
            <button onClick={() => edit(p.id, { action: 'add_alias', revision: p.revision, alias: alias.trim() })}>
              {text.save}
            </button>
          )}
        </div>
        <div className="candidate-edit">
          <label>
            {text.favoriteColor}{' '}
            <input
              value={favoriteColor}
              maxLength={32}
              placeholder={text.favoriteColorPlaceholder}
              onChange={e => setFavoriteColor(e.target.value)}
            />
          </label>
          {favoriteColor.trim() !== (p.proposal.profile?.favoriteColor ?? '') && (
            <button
              onClick={() =>
                edit(p.id, {
                  action: 'update_profile',
                  revision: p.revision,
                  profile: { favoriteColor: favoriteColor.trim() || null }
                })
              }
            >
              {text.save}
            </button>
          )}
        </div>
        {targets.length > 0 && (
          <div className="candidate-edit">
            <select
              className="ui-select"
              aria-label={text.mergeInto}
              value={into}
              onChange={e => setInto(e.target.value)}
            >
              <option value="">{text.mergeInto}</option>
              {targets.map(o => (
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
          </div>
        )}
      </div>
      <div className="record-actions">
        {p.conversation_id && <SourceLink conversation={p.conversation_id} />}
        <div>
          {p.state === 'confirmed' && <button onClick={() => act(p, 'end')}>{text.end}</button>}
          {p.state === 'confirmed' && <button onClick={() => act(p, 'withdraw')}>{text.withdraw}</button>}
          <button className="forget" onClick={() => forget('people', p.id)}>
            {text.forget}
          </button>
        </div>
      </div>
    </div>
  );
}

// “About me”: the same confirmed view the export carries, by category, each with its sources and a link to the
// place where it is changed. It adds no storage and no editing of its own.
export function AboutMe({ about }: { about: AboutView }) {
  const text = useUnderstandingText();
  const empty = Object.values(about).every(items => items.length === 0);
  const group = (
    title: string,
    rows: { key: string; label: string; sources: number[]; note?: string }[],
    anchor: string
  ) =>
    rows.length > 0 && (
      <div>
        <h4>{title}</h4>
        <ul>
          {rows.map(r => (
            <li key={r.key}>
              <details>
                <summary>
                  {r.label}
                  {r.note ? ` · ${r.note}` : ''}
                </summary>
                <div className="about-source">
                  <span>{text.sources(r.sources)}</span>
                  <a href={anchor}>{text.edit}</a>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <section className="about-me" aria-label={text.about}>
      <h3>{text.about}</h3>
      <p>{empty ? text.nothing : text.aboutHint}</p>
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
          label: `${p.proposal?.name ?? p.proposal?.aliases[0] ?? text.unnamed}（${p.proposal ? text.relations[p.proposal.relation] : ''}）${p.proposal?.profile?.favoriteColor ? ` · ${text.favoriteColor}：${p.proposal.profile.favoriteColor}` : ''}`,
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
