import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, HelpCircle, Lightbulb, X } from 'lucide-react';
import type { MemoryStatus } from '@meetmomo/momo-contract';
import { api, localChat } from './chat-api';
import { useUiLanguage, type UiLanguage } from './i18n';
import { guideNotes, guideSections, type Need, type Phrase, type Rule, type RuleId } from './phrase-guide-data';
import { forBuild, serverBuild, type Wording } from './server-build';

/** A location in the phrase guide that can be opened from a memory or design item. */
export type GuideTarget = {
  section?: string;
  rule?: RuleId;
  need?: Need;
  label?: string;
};

const table = {
  'zh-CN': {
    title: '说法指南',
    close: '关闭说法指南',
    intro: '点例句会填进输入框，改好再发。虚线框里是故意不识别的说法，可以用来测边界。',
    misses: '不会触发',
    notes: '通用边界',
    fill: '填入输入框',
    help: '查看支持的说法',
    separator: '：',
    states: { met: '已满足', unmet: '未满足', config: '需要配置', loading: '正在检查' },
    labels: {
      memory: '长期记忆',
      events: '整理安排',
      reflection: '学习习惯',
      people: '身边的人',
      traits: '生活习惯',
      timezone: '时区',
      personal: '真实模型',
      extractModel: '抽取模型',
      intentModel: '意图模型'
    },
    hints: {
      memory: '到「记忆与数据」勾选「允许长期记忆」。',
      events: '到「记忆与数据」勾选「对话后整理有日期的安排（试验）」。',
      reflection: '到「记忆与数据」勾选「学习我确认过的交流习惯」。',
      people: '到「记忆与数据」勾选「记住我提到的家人、朋友和同事（试验）」。',
      traits: '到「记忆与数据」勾选「慢慢了解我的作息和生活习惯（试验）」。',
      timezone: '还没有记录你的时区，退出后重新登录即可。',
      personal: '只在 /local 用真实模型聊天时生效。',
      extractModel:
        '在 .env 设置 MOMO_EXTRACT_MODEL（例如 qwen3:8b）；模型未通过 209 评估时还要设 MOMO_UNDERSTAND_TRIAL=true（仅限合成数据）。然后运行 pnpm dev:up。',
      intentModel:
        '在 .env 设置 MOMO_INTENT_MODEL；模型未通过 209 评估时还要设 MOMO_UNDERSTAND_TRIAL=true（仅限合成数据）。然后运行 pnpm dev:up。'
    }
  },
  en: {
    title: 'Phrase guide',
    close: 'Close phrase guide',
    intro: 'Click an example to fill the message box. Dashed ones are deliberately not recognized, to test the edges.',
    misses: 'Not recognized',
    notes: 'Everywhere',
    fill: 'Put in the message box',
    help: 'See supported ways to say it',
    separator: ': ',
    states: { met: 'ready', unmet: 'off', config: 'needs setup', loading: 'checking' },
    labels: {
      memory: 'Long-term memory',
      events: 'Dated plans',
      reflection: 'Learn habits',
      people: 'People',
      traits: 'Habits',
      timezone: 'Time zone',
      personal: 'Real model',
      extractModel: 'Extraction model',
      intentModel: 'Intent model'
    },
    hints: {
      memory: 'Turn on “Allow long-term memory” under Memory & data.',
      events: 'Turn on “Suggest dated plans after conversations (trial)” under Memory & data.',
      reflection: 'Turn on “Learn conversation habits I confirm” under Memory & data.',
      people: 'Turn on “Remember family, friends and colleagues I mention (trial)” under Memory & data.',
      traits: 'Turn on “Get to know my routine and lifestyle over time (trial)” under Memory & data.',
      timezone: 'Your time zone isn’t recorded yet. Log out and sign in again.',
      personal: 'Only with a real model at /local.',
      extractModel:
        'Set MOMO_EXTRACT_MODEL in .env (for example qwen3:8b). A model that has not passed MOMO-US-209 also needs MOMO_UNDERSTAND_TRIAL=true (synthetic data only). Then run pnpm dev:up.',
      intentModel:
        'Set MOMO_INTENT_MODEL in .env. A model that has not passed MOMO-US-209 also needs MOMO_UNDERSTAND_TRIAL=true (synthetic data only). Then run pnpm dev:up.'
    }
  }
} as const;
// Nobody reading a server page can change its setup, so no setup instructions there.
export const guideWording: Wording<typeof table> = {
  table,
  server: {
    'zh-CN': {
      intro: '点一个例句，它会填进输入框，改好再发。虚线框里的说法是故意认不出来的。',
      states: { config: '不一定能用' },
      labels: { extractModel: '识别模型', intentModel: '理解模型' },
      hints: {
        extractModel: '服务器没装识别模型时，这里有些说法记不下来。',
        intentModel: '服务器没装理解模型时，不是固定说法的话认不出来。'
      }
    },
    en: {
      intro: 'Tap an example to put it in the message box, then edit and send. The dashed ones are meant to be missed.',
      states: { config: 'may not work here' },
      labels: { extractModel: 'Recognition model', intentModel: 'Understanding model' },
      hints: {
        extractModel: 'Without a recognition model on the server, some of these are not recorded.',
        intentModel: 'Without an understanding model on the server, only set phrasings are recognized.'
      }
    }
  }
};
const copy = forBuild(guideWording);
const guide = guideSections(serverBuild);
type Text = (typeof table)['zh-CN'] | (typeof table)['en'];

// The switches and the time zone, as the memory page reads them. Older servers may omit the switches.
type Settings = Partial<Pick<MemoryStatus, 'enabled' | 'events' | 'reflection' | 'people' | 'traits' | 'timezone'>>;
type State = 'met' | 'unmet' | 'config' | 'loading';
function state(need: Need, settings?: Settings): State {
  if (need === 'personal') return localChat ? 'met' : 'unmet';
  // The models are the operator's environment; the page cannot see whether the API or the Worker uses one.
  if (need === 'extractModel' || need === 'intentModel') return 'config';
  if (!settings) return 'loading';
  if (need === 'timezone') return settings.timezone ? 'met' : 'unmet';
  if (need === 'memory') return settings.enabled ? 'met' : 'unmet';
  return settings.enabled && settings[need] === true ? 'met' : 'unmet';
}

function Needs({ needs, settings, text }: { needs: readonly Need[]; settings?: Settings; text: Text }) {
  return (
    <span className="guide-needs">
      {needs.map(need => {
        const current = state(need, settings);
        return (
          <span key={need} className="guide-need" data-need={need} data-state={current}>
            {current === 'met' ? (
              <Check size={12} aria-hidden />
            ) : current === 'unmet' ? (
              <X size={12} aria-hidden />
            ) : null}
            {text.labels[need]}
            <span className="sr-only">
              {text.separator}
              {text.states[current]}
            </span>
          </span>
        );
      })}
    </span>
  );
}
// What to do about each need that is off or needs setup. Nothing while the switches are still loading.
function Hints({ needs, settings, text }: { needs: readonly Need[]; settings?: Settings; text: Text }) {
  const open = needs
    .map(need => ({ need, current: state(need, settings) }))
    .filter(({ current }) => current === 'unmet' || current === 'config');
  if (!open.length) return null;
  return (
    <ul className="guide-hints">
      {open.map(({ need, current }) => (
        <li key={need} data-need={need} data-state={current}>
          {text.hints[need]}
        </li>
      ))}
    </ul>
  );
}

function Phrases({
  phrases,
  language,
  pick,
  miss = false
}: {
  phrases: readonly Phrase[];
  language: UiLanguage;
  pick: (text: string) => void;
  miss?: boolean;
}) {
  const text = copy[language];
  return (
    <ul className="guide-phrases" data-miss={miss || undefined} aria-label={miss ? text.misses : undefined}>
      {phrases.map(p => (
        <li key={p.text}>
          <button type="button" className="guide-phrase" title={text.fill} onClick={() => pick(p.text)}>
            {p.text}
          </button>
          {p.note && <small>{p.note[language]}</small>}
        </li>
      ))}
    </ul>
  );
}

function RuleView({ rule, language, pick }: { rule: Rule; language: UiLanguage; pick: (text: string) => void }) {
  return (
    <div className="guide-rule" data-rule={rule.id}>
      <h3>{rule.title[language]}</h3>
      <p>{rule.effect[language]}</p>
      <Phrases phrases={rule.hits} language={language} pick={pick} />
      {rule.misses && (
        <>
          <span className="guide-label" aria-hidden>
            {copy[language].misses}
          </span>
          <Phrases phrases={rule.misses} language={language} pick={pick} miss />
        </>
      )}
    </div>
  );
}

// What the current rules recognize, with phrases to try (MOMO-EPIC-005). Picking one only fills the message box.
export function PhraseGuide({
  pick,
  close,
  disabled,
  target
}: {
  pick?: (text: string) => void;
  close: () => void;
  disabled: boolean;
  target?: GuideTarget;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const [settings, setSettings] = useState<Settings>();
  const choose = pick ?? (() => {});
  const targetSection =
    target?.section ??
    (target?.rule ? guide.find(section => section.rules.some(rule => rule.id === target.rule))?.id : undefined) ??
    (target?.need ? guide.find(section => section.needs.includes(target.need!))?.id : undefined);
  const focusedSection = targetSection ? guide.find(section => section.id === targetSection) : undefined;
  const sections = focusedSection ? [focusedSection] : guide;
  useEffect(() => {
    const abort = new AbortController();
    // Read again when the window regains focus, e.g. after a switch changed in another tab.
    const load = () =>
      api<Settings>('/memory', 'GET', undefined, abort.signal).then(
        result => {
          if (!abort.signal.aborted) setSettings(result);
        },
        () => {
          // Keep the last known switches. Without any, the requirements stay neutral.
        }
      );
    void load();
    window.addEventListener('focus', load);
    return () => {
      window.removeEventListener('focus', load);
      abort.abort();
    };
  }, []);
  useEffect(() => {
    if (!target?.rule) return;
    const frame = requestAnimationFrame(() => {
      const matches = document.querySelectorAll<HTMLElement>(`.phrase-guide [data-rule="${target.rule}"]`);
      matches[matches.length - 1]?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [target?.rule]);
  return (
    <section className="phrase-guide" aria-labelledby="phrase-guide-title">
      <div className="guide-heading">
        <Lightbulb size={18} aria-hidden />
        <h2 id="phrase-guide-title">{text.title}</h2>
        <button type="button" aria-label={text.close} onClick={close}>
          <X size={18} />
        </button>
      </div>
      <p className="guide-intro">{text.intro}</p>
      <fieldset className="guide-body" disabled={disabled}>
        {sections.map((section, index) => (
          <details
            key={section.id}
            open={targetSection ? targetSection === section.id : index === 0}
            data-section={section.id}
          >
            <summary>
              <span className="guide-section">{section.title[language]}</span>
              <ChevronDown className="guide-chevron" size={16} aria-hidden />
              {section.needs.length > 0 && <Needs needs={section.needs} settings={settings} text={text} />}
            </summary>
            <p>{section.summary[language]}</p>
            <Hints needs={section.needs} settings={settings} text={text} />
            {(target?.rule ? section.rules.filter(rule => rule.id === target.rule) : section.rules).map(rule => (
              <RuleView key={rule.id} rule={rule} language={language} pick={choose} />
            ))}
          </details>
        ))}
        {!focusedSection && (
          <div className="guide-notes">
            <h3>{text.notes}</h3>
            <ul>
              {guideNotes.map(note => (
                <li key={note.en}>{note[language]}</li>
              ))}
            </ul>
          </div>
        )}
      </fieldset>
    </section>
  );
}

/**
 * Small contextual entry point for the phrase guide. It keeps the full guide in a
 * dialog so memory and design rows can explain their supported wording without
 * taking the user away from the current workspace.
 */
export function GuideHelpButton({
  target,
  pick,
  disabled = false,
  openGuide
}: {
  target?: GuideTarget;
  pick?: (text: string) => void;
  disabled?: boolean;
  openGuide?: (target?: GuideTarget) => void;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  useEffect(() => {
    const element = dialog.current;
    return () => {
      if (element?.open) element.close();
    };
  }, []);
  return (
    <>
      <button
        type="button"
        className="guide-help-button"
        aria-label={text.help}
        title={text.help}
        disabled={disabled}
        onClick={event => {
          // Help buttons can sit inside a checkbox label in the memory inspector.
          // Prevent that click from toggling the setting as the dialog opens.
          event.preventDefault();
          event.stopPropagation();
          if (openGuide) openGuide(target);
          else setOpen(true);
        }}
      >
        <HelpCircle size={15} aria-hidden />
      </button>
      {!openGuide && (
        <dialog
          ref={dialog}
          className="guide-dialog"
          aria-labelledby="phrase-guide-title"
          onCancel={event => {
            event.preventDefault();
            setOpen(false);
          }}
        >
          <PhraseGuide target={target} pick={pick} close={() => setOpen(false)} disabled={disabled} />
        </dialog>
      )}
    </>
  );
}
