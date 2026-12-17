import { z } from 'zod';

// The HTTP contract of the chat API (/api/chat and /api/local), shared by the API and the web client.
// Request bodies are zod schemas the API parses. Responses are the JSON shapes the API sends; route handlers
// check their values against them with `satisfies`. The web client imports types only, so a field renamed on
// either side fails the build instead of the page. Timestamps are ISO strings, as JSON carries them.

// ── Vocabulary ────────────────────────────────────────────────────────────────────────────────────────────
export const factKeys = ['city', 'housing', 'name', 'preference', 'color', 'job'] as const;
export type FactKey = (typeof factKeys)[number];
export type DeletionKey = FactKey | 'all';
export type Kind = 'normal' | 'safe' | 'crisis' | 'other' | 'fault';
export type ProposalKind = 'event' | 'habit';
export type EventProposal = { title: string; date: string; replaces?: string };
export type HabitProposal = { category: 'fewer_questions'; scope: 'everyday_sharing' };

// ── Requests ──────────────────────────────────────────────────────────────────────────────────────────────
export const uuid = z.uuid();
export const loginRequest = z.strictObject({ user: z.string().min(1).max(64), password: z.string().min(1).max(128) });
export const messageRequest = z.strictObject({
  client_message_id: uuid,
  externalModel: z.string().min(1).max(128).optional(),
  input: z
    .string()
    .min(1)
    .max(2000)
    .refine(text => !!text.trim())
});
export const deletionScope = z.strictObject({
  key: z.enum([...factKeys, 'all']),
  extras: z.array(z.number().int().positive()).max(1000).default([])
});
export const deletionRequest = deletionScope.extend({ revision: z.string().length(64) });
const text = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    .refine(value => !value.includes('\0'));
export const agentInput = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(24)
    .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .·_-]*$/u),
  description: text(300),
  style: text(120),
  version: z.number().int().nonnegative()
});
export type LoginRequest = z.input<typeof loginRequest>;
export type MessageRequest = z.input<typeof messageRequest>;
export type DeletionScope = z.input<typeof deletionScope>;
export type DeletionRequest = z.input<typeof deletionRequest>;
export type AgentInput = z.input<typeof agentInput>;

// ── Responses ─────────────────────────────────────────────────────────────────────────────────────────────
export type ModelOption = { provider: 'ollama' | 'openai'; model: string; state: 'ready' | 'missing' | 'offline' };
// GET /model (local chat only). Without a usable model, the OpenAI entry reports `unconfigured`.
export type ModelResponse =
  (ModelOption & { options: ModelOption[] }) | { provider: 'openai'; state: 'unconfigured'; model: null; options: [] };

export type Agent = Omit<z.infer<typeof agentInput>, 'version'>;
// GET /conversations (local) and PUT /agent.
export type AgentProfile = Agent & { version: number };

// GET /conversations
export type Conversations = { user: string; agent?: AgentProfile; conversations: { id: string; created_at: string }[] };
// POST /conversations, POST /exports, POST /speech/:reply
export type Created = { id: string };

// POST /conversations/:id/turns
export type TurnAccepted = { id: string; state: string };
export type Reply = { reply_id: string; client_message_id: string; input: string; reply: string; kind: Kind };
export type PendingTurn = { client_message_id: string; state: string; input: string };
// GET /conversations/:id/turns?after=<cursor>
export type History = {
  revision: number;
  cursor: number;
  more: boolean;
  replies: Reply[];
  pending: PendingTurn[];
  dataVersion: number;
};

// GET /channels
export type InboxItem = { id: string; body: string; sent_at: string; read_at: string | null };
export type Channels = {
  user: string;
  available: { greeting: boolean; speech: boolean };
  greeting: boolean;
  speech: boolean;
  paused: boolean;
  timezone: string | null;
  inbox: InboxItem[];
};

// GET /memory
export type MemoryFact = {
  fact_key: FactKey;
  item: string;
  value: string | null;
  state: string;
  source_no: number;
  turn_id: string;
  valid_from: string;
  valid_until: string | null;
  conversation_id: string;
  overdue: boolean;
  active: boolean;
  uncertain: boolean;
  latest: boolean;
};
// A rejected or revoked proposal keeps no content, so `proposal` may be null for either kind.
export type MemoryProposal = {
  id: string;
  state: string;
  revision: number;
  source_no: number;
  conversation_id: string;
  created_at: string;
  decided_at: string | null;
  expired: boolean;
} & ({ kind: 'event'; proposal: EventProposal | null } | { kind: 'habit'; proposal: HabitProposal | null });
export type MemoryStatus = {
  enabled: boolean;
  version: number;
  reflection: boolean;
  events: boolean;
  timezone: string | null;
  facts: MemoryFact[];
  candidates: MemoryProposal[];
};
// PUT /memory/candidates/:id/<action>
export type Decision = { id: string; state: string; proposal: EventProposal | HabitProposal | null; revision: number };

// POST /deletions/preview
export type DeletionPlan = {
  key: DeletionKey;
  cutoff: number;
  revision: string;
  turns: number[];
  extras: number[];
  fragments: { source: number; required: boolean; snippet?: string }[];
  facts: number | null;
  files: number | null;
};
// POST /deletions (201)
export type DeletionReceipt = { id: string; proof: string };
// POST /deletions/:id/status
export type DeletionStatus = {
  disabled: true;
  stages: { operation: 'online' | 'external' | 'backup'; state: string; overdue: boolean }[];
  complete: boolean;
};
// POST /exports (202)
export type ExportTicket = { id: string; expires: string };
