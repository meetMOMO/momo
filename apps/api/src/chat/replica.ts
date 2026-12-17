import { execFile } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  asUser,
  buildProjection,
  renderProjection,
  sql,
  type Database,
  type Projection
} from '@meetmomo/momo-database';
import type { Message } from './companion.js';

// An optional external companion identity (Letta). PostgreSQL stays the only writer of what it may know:
// its memory is the rendered authorized projection, rebuilt from scratch after any deletion or consent
// change. Each reply uses a fresh conversation, so a rejected or cancelled draft is never reused.
export class Unavailable extends Error {}
export interface CompanionBackend {
  name: string;
  createAgent(role: string): Promise<string>;
  writeMemory(agentId: string, text: string): Promise<void>;
  generate(agentId: string, messages: Message[], signal: AbortSignal): Promise<string>;
  purge(agentId: string): Promise<void>;
}
type Binding = {
  agent_id: string;
  projection: string | null;
  data_version: number | null;
  consent_version: number | null;
};
type Account = Parameters<typeof buildProjection>[1];

export function replica(db: Database, backend: CompanionBackend, role = 'momo') {
  // Serialize work per account inside this process. Every reply and every sweep touches the same MemFS git
  // repository, and two writers would race on its index lock or leave a stale projection behind. Replicas
  // live on this host's disk, so a process-local queue matches where the conflict can happen. Another
  // process can still create a second agent: the unique binding keeps one and the loser purges its own.
  const queues = new Map<string, Promise<unknown>>();
  async function exclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = queues.get(key) ?? Promise.resolve();
    const turn = previous.then(work, work);
    const tail = turn.catch(() => {});
    queues.set(key, tail);
    try {
      return await turn;
    } finally {
      if (queues.get(key) === tail) queues.delete(key);
    }
  }
  // Drop every copy that no longer matches the account's data and consent versions, or was revoked by
  // a full deletion or a removed conversation. A failed purge keeps the row, so it is retried and the
  // online deletion check stays incomplete.
  async function sweepNow(user: string) {
    const stale = await asUser(
      db,
      user,
      async tx =>
        (
          await tx.execute<{
            agent_id: string;
          }>(sql`select c.agent_id from companion_agents c join accounts a on a.user_id=c.user_id
            where c.user_id=${user} and c.role=${role} and (c.revoked_at is not null or (c.projection is not null and
              (c.data_version is distinct from a.data_version or c.consent_version is distinct from a.memory_version)))`)
        ).rows
    );
    for (const { agent_id } of stale) {
      try {
        await backend.purge(agent_id);
      } catch {
        console.warn('companion replica purge pending');
        continue;
      }
      await asUser(db, user, tx =>
        tx.execute(sql`delete from companion_agents where user_id=${user} and role=${role} and agent_id=${agent_id}`)
      );
    }
  }
  const sweep = (user: string) => exclusive(user, () => sweepNow(user));
  // One identity per account and role. Concurrent first uses may both create an agent; the loser purges its own.
  async function bind(user: string) {
    const current = async () =>
      (
        await asUser(
          db,
          user,
          async tx =>
            (
              await tx.execute<Binding>(
                sql`select agent_id,projection,data_version,consent_version from companion_agents where user_id=${user} and role=${role} and revoked_at is null`
              )
            ).rows
        )
      )[0];
    const existing = await current();
    if (existing) return existing;
    const created = await backend.createAgent(role);
    const inserted = await asUser(
      db,
      user,
      async tx =>
        (
          await tx.execute(sql`insert into companion_agents(user_id,role,backend,agent_id) values (${user},${role},${backend.name},${created})
            on conflict do nothing`)
        ).rowCount
    );
    if (!inserted) await backend.purge(created).catch(() => console.warn('companion replica purge pending'));
    const bound = await current();
    if (!bound) throw new Unavailable();
    return bound;
  }
  function prepare(user: string, projection: Projection) {
    return exclusive(user, async () => {
      await sweepNow(user);
      const binding = await bind(user);
      if (binding.projection !== projection.version) {
        await backend.writeMemory(binding.agent_id, renderProjection(projection));
        await asUser(db, user, tx =>
          tx.execute(sql`update companion_agents set projection=${projection.version},data_version=${projection.dataVersion},
          consent_version=${projection.consentVersion} where user_id=${user} and role=${role} and agent_id=${binding.agent_id} and revoked_at is null`)
        );
      }
      return binding.agent_id;
    });
  }
  return {
    backend: backend.name,
    sweep,
    projection: (tx: Parameters<typeof buildProjection>[0], account: Account, at: Date) =>
      buildProjection(tx, account, at),
    async generate(user: string, projection: Projection, messages: Message[], signal: AbortSignal) {
      const agent = await prepare(user, projection);
      signal.throwIfAborted();
      return backend.generate(agent, messages, signal);
    }
  };
}
export type Replica = ReturnType<typeof replica>;

// Letta Code's local backend, loaded only when MOMO_COMPANION=letta. Without the SDK every call is
// Unavailable and the engine keeps using the local model path.
type LettaModule = { LettaAgentClient: new (options: { backend: 'local' }) => LettaClient };
type LettaClient = {
  createAgent(options: Record<string, unknown>): Promise<string>;
  agents?: { delete?(id: string): Promise<unknown> };
  conversations: {
    create(options: { agentId: string }): Promise<{ id: string }>;
    delete?(id: string): Promise<unknown>;
  };
  resumeSession(
    id: string,
    options: Record<string, unknown>
  ): {
    send(text: string): Promise<void>;
    stream(): AsyncIterable<{
      type: string;
      success?: boolean;
      origin?: unknown;
      conversationId?: string;
      result?: string;
    }>;
    close(): Promise<void>;
  };
  close(): Promise<void>;
};
const run = promisify(execFile);
export function lettaLocalBackend(env: NodeJS.ProcessEnv): CompanionBackend {
  const store = env.LETTA_LOCAL_BACKEND_DIR;
  const model = env.OPENAI_MODEL?.trim();
  const specifier = '@letta-ai/letta-agent-sdk';
  async function client() {
    if (!store || !model) throw new Unavailable();
    const sdk = (await import(specifier).catch(() => {
      throw new Unavailable();
    })) as LettaModule;
    return new sdk.LettaAgentClient({ backend: 'local' });
  }
  const memoryDir = (agent: string) => {
    if (!/^agent-local-[a-f0-9-]+$/.test(agent)) throw new Error('unexpected agent');
    return join(store!, 'memfs', agent);
  };
  return {
    name: 'letta-local',
    async createAgent(role) {
      const letta = await client();
      try {
        return await letta.createAgent({
          model: `openai/${model}`,
          baseTools: [],
          skillSources: [],
          dreaming: { trigger: 'off' },
          name: role,
          persona: 'An AI companion. The conversation messages carry the rules for each reply.',
          human: '',
          memfs: true,
          systemPrompt: 'Follow the rules in the first message of each conversation.\n{CORE_MEMORY}'
        });
      } finally {
        await letta.close();
      }
    },
    // Replace the whole committed human block, keeping the SDK's front matter.
    async writeMemory(agent, text) {
      const cwd = join(memoryDir(agent), 'memory');
      const path = join(cwd, 'human.md');
      const current = await readFile(path, 'utf8');
      const front = current.match(/^---\n[\s\S]*?\n---\n/)?.[0] ?? '';
      await writeFile(path, `${front}${text}\n`);
      await run(
        'git',
        [
          '-c',
          'user.name=Momo',
          '-c',
          'user.email=replica@example.invalid',
          'commit',
          // A new projection version can render to the same text. That must not fail the reply.
          '--allow-empty',
          '-m',
          'Authorized projection',
          '--',
          'human.md'
        ],
        { cwd }
      );
    },
    async generate(agent, messages, signal) {
      const letta = await client();
      const { id } = await letta.conversations.create({ agentId: agent });
      const session = letta.resumeSession(id, {
        allowedTools: [],
        toolset: { base: 'none' },
        skillSources: [],
        dreaming: { trigger: 'off' },
        cwd: store
      });
      try {
        await session.send(messages.map(m => `[${m.role}]\n${m.content}`).join('\n\n'));
        for await (const message of session.stream()) {
          signal.throwIfAborted();
          if (message.type === 'error' || message.type === 'tool_call' || message.type === 'tool_result') break;
          if (
            message.type === 'result' &&
            message.success &&
            !message.origin &&
            message.conversationId === id &&
            message.result?.trim()
          )
            return message.result.trim();
        }
        throw new Unavailable();
      } finally {
        await session.close();
        // The conversation holds this turn's prompt. Never keep it once the reply is out.
        await letta.conversations.delete?.(id).catch(() => {});
        await letta.close();
      }
    },
    // Deleting the agent through the API leaves MemFS and Git behind, so remove the directory as well.
    async purge(agent) {
      const letta = await client();
      let removed = false;
      try {
        // A missing delete API must not look like success. Keep the binding so the purge is retried.
        if (letta.agents?.delete) {
          await letta.agents.delete(agent);
          removed = true;
        }
      } finally {
        await letta.close();
      }
      await rm(memoryDir(agent), { recursive: true, force: true });
      if (!removed) throw new Error('agent deletion is not supported by this SDK');
    }
  };
}
