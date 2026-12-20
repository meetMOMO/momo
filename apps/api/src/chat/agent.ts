import { z } from 'zod';
import { sql, type Transaction } from '@meetmomo/momo-database';
import { agentInput, defaultAgent, type AgentRow, type StoredAgent } from '@meetmomo/momo-core';
import { Denied } from './store.js';

export { agentInput, defaultAgent, localPersona, type Agent, type AgentRow } from '@meetmomo/momo-core';

export async function readAgent(tx: Transaction, user: string) {
  const [row] = (
    await tx.execute<AgentRow & { memory: boolean }>(sql`
      select r.agent_profile,r.agent_version,a.memory
      from relations r join accounts a on a.user_id=r.user_id
      where r.user_id=${user}`)
  ).rows;
  if (!row) throw new Denied(401);
  const stored = (row.agent_profile ?? defaultAgent) as StoredAgent;
  const { companionFavoriteColor, companionFavoriteColorSource, ...publicProfile } = stored;
  return {
    ...publicProfile,
    ...(row.memory && companionFavoriteColor
      ? {
          rememberedFavoriteColor: companionFavoriteColor,
          ...(companionFavoriteColorSource !== undefined
            ? { rememberedFavoriteColorSource: companionFavoriteColorSource }
            : {})
        }
      : {}),
    version: row.agent_version
  };
}

export async function saveAgent(tx: Transaction, user: string, { version, ...profile }: z.infer<typeof agentInput>) {
  // A profile edit must invalidate an in-flight generation, without advancing emotional state.
  // Clearing the manual value also clears its conversation-learned fallback, so an old value cannot return.
  const [current] = (
    await tx.execute<AgentRow>(sql`select agent_profile,agent_version from relations where user_id=${user}`)
  ).rows;
  if (!current || current.agent_version !== version) throw new Denied(409);
  const previous = (current.agent_profile ?? defaultAgent) as StoredAgent;
  const keepManual = profile.favoriteColor === undefined && previous.favoriteColor !== undefined;
  const keepRemembered = profile.favoriteColor === undefined;
  const next: StoredAgent = {
    ...profile,
    ...(keepManual ? { favoriteColor: previous.favoriteColor } : {}),
    ...(keepRemembered && previous.companionFavoriteColor
      ? { companionFavoriteColor: previous.companionFavoriteColor }
      : {})
  };
  const updated = await tx.execute(sql`update relations set agent_profile=${JSON.stringify(next)}::jsonb,
    agent_version=agent_version+1 where user_id=${user} and agent_version=${version}`);
  if (!updated.rowCount) throw new Denied(409);
  return {
    ...profile,
    ...(next.companionFavoriteColor
      ? {
          rememberedFavoriteColor: next.companionFavoriteColor,
          ...(next.companionFavoriteColorSource !== undefined
            ? { rememberedFavoriteColorSource: next.companionFavoriteColorSource }
            : {})
        }
      : {}),
    version: version + 1
  };
}
