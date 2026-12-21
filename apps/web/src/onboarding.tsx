import { useId, useState } from 'react';
import type { OnboardingChoice } from '@meetmomo/momo-contract';
import type { UiLanguage } from './i18n';
import { onboardingFacets, onboardingItems, onboardingText, type OnboardingItem } from './onboarding-copy';

type Choice = Extract<OnboardingChoice, { action: 'choose' }>;
type Selected = Record<OnboardingItem, boolean>;
const empty: Selected = { memory: false, events: false, reflection: false, people: false, traits: false };

// Shown in place of the start button while the account has never decided. Nothing is ticked, and nothing is
// applied until the user presses the first button. The second button changes no switch.
export function Onboarding({
  language,
  local,
  busy,
  failed,
  start,
  skip
}: {
  language: UiLanguage;
  local: boolean;
  busy: boolean;
  failed: boolean;
  start: (choice: Choice) => void;
  skip: () => void;
}) {
  const text = onboardingText(language, local);
  const heading = useId();
  const [selected, setSelected] = useState<Selected>(empty);
  function toggle(item: OnboardingItem, checked: boolean) {
    // The four trial items need long-term memory. Clearing it clears them, so nothing stays ticked unseen.
    setSelected(previous => (item === 'memory' && !checked ? empty : { ...previous, [item]: checked }));
  }
  return (
    <section className="onboarding" lang={language} aria-labelledby={heading}>
      <h2 id={heading}>{text.title}</h2>
      <p>{text.intro}</p>
      <p>{text.scope}</p>
      <p>{text.dependency}</p>
      <fieldset disabled={busy}>
        {onboardingItems.map(item => (
          <div className="onboarding-item" key={item} data-item={item}>
            <label>
              <input
                type="checkbox"
                checked={selected[item]}
                disabled={item !== 'memory' && !selected.memory}
                onChange={event => toggle(item, event.target.checked)}
              />{' '}
              <b>{text.items[item].label}</b>
            </label>
            <dl>
              {onboardingFacets.map(facet => (
                <div key={facet}>
                  <dt>{text.facets[facet]}</dt>
                  <dd>{text.items[item][facet]}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </fieldset>
      {failed && <p role="alert">{text.failed}</p>}
      <div className="onboarding-actions">
        <button
          className="btn primary"
          type="button"
          disabled={busy}
          onClick={() => start({ action: 'choose', ...selected })}
        >
          {text.start}
        </button>
        <button className="btn secondary" type="button" disabled={busy} onClick={skip}>
          {text.skip}
        </button>
      </div>
      <p className="onboarding-note">{text.skipNote}</p>
    </section>
  );
}
