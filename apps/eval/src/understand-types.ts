import type { IntentLabel, KnownPerson, RelationType, TraitCategory } from '@meetmomo/momo-database';

// Evaluation data for MOMO-US-209. Fictional people only: no tryout text and no account data.
export type Lang = 'zh' | 'en';
export type IntentCase = { id: string; lang: Lang; input: string; gold: IntentLabel; hard?: boolean };
export type GoldPerson = { action: 'new' | 'alias' | 'end'; relation: RelationType; name: string | null };
export type ExtractionCase = {
  id: string;
  lang: Lang;
  input: string;
  known?: KnownPerson[];
  people: GoldPerson[];
  traits: TraitCategory[];
  // `excluded`: sensitive, crisis, hypothetical, quoted, joking or second-hand. `transient`: a one-off state.
  tag?: 'excluded' | 'transient';
};
// One user's messages over time. `hours` counts from the first message. `gold` lists the trait categories that
// should become a candidate once every message has been processed (MOMO-US-111 evidence rules).
export type TraitMessage = { conversation: string; hours: number; input: string };
export type TraitSequence = {
  id: string;
  lang: Lang;
  messages: TraitMessage[];
  gold: TraitCategory[];
  tag?: 'excluded' | 'transient';
};
