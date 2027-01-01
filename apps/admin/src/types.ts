// What the console API answers (apps/admin-api). Apps may not import each other, so the page names what it reads.
// `anyone`: while registration is on, nobody needs an invitation (D-41).
export type Me = {
  name: string;
  role: 'duty' | 'ops' | 'admin';
  debug: boolean;
  registration: boolean;
  anyone: boolean;
};

export type Case = {
  case: string;
  at: string;
  reason: string;
  region: string;
  closed: boolean;
  notified: boolean;
  unattended: boolean;
  claimed_by: string | null;
  claimed_at: string | null;
  mine: boolean;
  disposition: string | null;
  contact: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
};
export type Contact = {
  account: string;
  // The person has deleted everything, and the contact went with it.
  deleted: boolean;
  // `changed_at`: when the person last replaced it. `check`: an older backup came back since, and nobody has said whether
  // this is still the one. An older server says neither.
  contact: { name: string; phone: string; changed_at?: string | null; check?: boolean } | null;
  notices: { receiver: string; plan: string; shift: string; outcome: string; at: string }[];
};
export type Complaint = {
  source: 'complaint' | 'notice';
  id: string;
  account: string;
  kind: 'complaint' | 'appeal';
  category: string;
  text: string | null;
  created_at: string;
  due_at: string;
  answer: string | null;
  answered_at: string | null;
  answered_by: string | null;
  overdue: boolean;
  // The replies are stopped now, and the answer decides whether they start again.
  stopped: boolean;
  // What stops them, whatever this one is about. Staff stopped or locked the account, which only an administrator undoes,
  // or the person said that they are under age. Nobody can log in to a locked one, so nobody reads the answer.
  suspended: boolean;
  locked: boolean;
  minor: boolean;
};
export type Status = {
  at: string;
  alerts: string[];
  // Messages without a reply, and for how many seconds the oldest has waited. `lost`: an error ended them lately.
  unanswered: { waiting: number; oldest: number; lost: number };
  queue: { waiting: number; oldest: number; failed: number; unknown: number; escalations: number };
  screening: {
    total: number;
    timeout: number;
    error: number;
    blocked: number;
    indeterminate: number;
    budget: number;
    keywordOnly: number;
  };
  intent: {
    total: number;
    rule: number;
    model: number;
    fallback: number;
    timeout: number;
    error: number;
    invalid: number;
    p95Ms: number;
  };
  latency: { count: number; p50Ms: number; p95Ms: number; stagesP95: Record<string, number> };
  jobs: {
    id: string;
    operation: string;
    state: string;
    attempts: number;
    error: string | null;
    at: string;
    replay: boolean;
  }[];
  incidents: Incident[];
  // Null when no group is set up.
  notices: {
    paused_until: string | null;
    faults: { item: string; name: string; says: string; since: string; cleared_at: string | null; state: string }[];
  } | null;
};
export type Incident = { id: string; channel: 'replies' | 'text' | 'speech'; cases: string[]; at: string };
export type Accounts = {
  total: number;
  accounts: {
    account: string;
    created_at: string | null;
    last_input: string | null;
    disabled: boolean;
    minor: boolean;
    suspended: boolean;
    deleted: boolean;
    agreed: boolean;
    // Signs in with Apple, so there is no password (MOMO-US-615).
    apple?: boolean;
    // A temporary password was made and nobody has logged in with it.
    temporary?: boolean;
    logins: number;
  }[];
};
export type Invitation = {
  id: string;
  issuer: string;
  created_at: string;
  expires_at: string;
  uses: number;
  used: number;
  state: 'open' | 'revoked' | 'expired' | 'spent';
  accounts: string[];
};
export type Conversations = {
  account: string;
  conversations: {
    id: string;
    created_at: string;
    removed: boolean;
    client: string;
    turns: number;
    last: string | null;
  }[];
};
export type Turn = { no: number; at: string } & (
  | { removed: true }
  | {
      removed: false;
      input: string | null;
      reply: string | null;
      committed_at: string | null;
      state: string;
      kind: string;
      screen: string | null;
      screen_keyword: boolean | null;
      screen_version: string | null;
      intent: string | null;
      intent_source: string | null;
      intent_confidence: number | null;
      intent_conflict: string | null;
      intent_ms: number | null;
      timings: Record<string, number> | null;
      tone: string | null;
      persona: string | null;
      policy: string | null;
      build: string | null;
      model: string | null;
      case_reason: string | null;
      calls: {
        step: string;
        model: string;
        outcome: string;
        at: string;
        input_tokens: number | null;
        output_tokens: number | null;
        characters: number | null;
      }[];
    }
);
export type Memory = {
  enabled: boolean;
  items: {
    kind: string;
    key: string | null;
    value: string | null;
    proposal: unknown;
    state: 'confirmed' | 'pending';
    source: number | null;
    at: string;
    until: string | null;
  }[];
  people: { name: string; relation: string | null; aliases: string[] | null; profile: unknown }[];
};
export type Usage = {
  priced: boolean;
  rows: {
    day: string;
    model: string;
    speech: boolean;
    calls: number;
    input_tokens: number;
    output_tokens: number;
    characters: number;
    uncounted: number;
    unknown: number;
    cost: number | null;
  }[];
};
type Counts = Record<string, number>;
export type Feedback = {
  from: string;
  to: string;
  delivered: number;
  notices: number;
  categories: Counts;
  appeals: number;
  versions: {
    build: string;
    model: string;
    persona: string;
    policy: string;
    delivered: number;
    notices: number;
    categories: Counts;
    appeals: number;
  }[];
};
export type Deletion = {
  id: string;
  at: string;
  everything: boolean;
  overdue: boolean;
  stages: Partial<Record<'online' | 'external' | 'backup', string>>;
};
export type Settings = Partial<
  Record<
    'api' | 'worker',
    {
      at: string;
      settings: {
        build: string | null;
        trial: boolean;
        steps: Record<string, { model?: string; address?: string } | null>;
        devices?: string;
        apple?: boolean;
        region?: string | null;
        support_checked?: string | null;
        oncall_plan?: boolean;
      };
    }
  >
>;
export type Entry = {
  id: string;
  at: string;
  operator_name: string;
  action: string;
  target: string | null;
  reason: string | null;
  detail: Record<string, unknown>;
};
export type Way = 'reply' | 'speech' | 'hearing';
export type ProviderSettings = {
  base_url: string;
  model?: string;
  voices?: string[];
  daily?: number;
  company?: string;
  stored_in?: string[];
  computed_in?: string[];
  retention?: string;
  training?: string;
  source?: string;
  checked?: string;
  key_tail?: string;
  key_at?: string;
};
export type Provider = {
  id: string;
  name: string;
  step: Way;
  adapter: 'chat' | 'minimax' | 'bailian';
  changed_at: string;
  draft: ProviderSettings | null;
  live: ProviderSettings | null;
  missing: string[];
  check: {
    id: string;
    asked_at: string;
    finished_at: string | null;
    result: { ok: boolean; ms?: number; status?: number; code?: string | number } | null;
    current: boolean;
  } | null;
};
export type Region = {
  code: string;
  name: string;
  stored_in: string[];
  computed_in: string[];
  phone: string | null;
  phone_source: string | null;
  phone_checked: string | null;
  opened: boolean;
  people: boolean;
  evaluated: string[];
  routes: Partial<Record<Way, { providers: string[]; previous: string[] | null; changed_at: string }>>;
};
export type Setup = {
  server: {
    region: string | null;
    country: string | null;
    lock: string | null;
    hosts: string[];
    steps: Record<string, { model?: string; address?: string } | null>;
  };
  regions: Region[];
  providers: Provider[];
};
export type InvitationRegions = { open: { code: string; name: string }[]; given: Record<string, string> };
