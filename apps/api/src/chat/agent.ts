import { z } from 'zod';
import { sql, type Transaction } from '@meetmomo/momo-database';
import { agentInput, defaultAgent, type AgentRow, type StoredAgent } from '@meetmomo/momo-core';
import { Denied } from './store.js';

export { defaultAgent, localPersona, type Agent, type AgentRow } from '@meetmomo/momo-core';

export async function readAgent(tx: Transaction, user: string) {
  const [row] = (
    await tx.execute<AgentRow & { memory: boolean }>(sql`
      select r.agent_profile,r.agent_version,a.memory
      from relations r join accounts a on a.user_id=r.user_id
      where r.user_id=${user}`)
  ).rows;
  if (!row) throw new Denied(401);
  const stored: StoredAgent = { ...defaultAgent, ...row.agent_profile };
  const { companionFavoriteColor, companionFavoriteColorSource, ...publicProfile } = stored;
  return {
    ...publicProfile,
    ...(row.memory && companionFavoriteColor && companionFavoriteColorSource
      ? {
          rememberedFavoriteColor: companionFavoriteColor,
          rememberedFavoriteColorSource: companionFavoriteColorSource
        }
      : {}),
    version: row.agent_version
  };
}

// `offered`: whether a service offers the voice (MOMO-US-411). One that is gone may stay, so the rest can still be edited.
export async function saveAgent(
  tx: Transaction,
  user: string,
  { version, ...profile }: z.infer<typeof agentInput>,
  offered = true
) {
  // A profile edit must invalidate an in-flight generation, without advancing emotional state.
  // Clearing the manual value also clears its conversation-learned fallback, so an old value cannot return.
  const [current] = (
    await tx.execute<AgentRow>(sql`select agent_profile,agent_version from relations where user_id=${user}`)
  ).rows;
  if (!current || current.agent_version !== version) throw new Denied(409);
  const previous = (current.agent_profile ?? defaultAgent) as StoredAgent;
  if (!offered && profile.voice !== previous.voice) throw new Denied(400);
  const next: StoredAgent = { ...profile };
  if (next.favoriteColor === null) delete next.favoriteColor;
  if (profile.favoriteColor === undefined) {
    if (previous.favoriteColor) next.favoriteColor = previous.favoriteColor;
    if (previous.companionFavoriteColor && previous.companionFavoriteColorSource) {
      next.companionFavoriteColor = previous.companionFavoriteColor;
      next.companionFavoriteColorSource = previous.companionFavoriteColorSource;
    }
  } else if (
    previous.companionFavoriteColor ||
    (previous.favoriteColor && profile.favoriteColor !== previous.favoriteColor)
  ) {
    // Keep the user's visible chat history on a profile edit, but retire references in future
    // exports and revoke downloads already containing the old role preference.
    await tx.execute(sql`update turns set used_keys=array_append(used_keys,'companion-color:retired')
      where user_id=${user} and state='committed' and not ('companion-color:retired'=any(used_keys))
      and (source_no=${previous.companionFavoriteColorSource ?? null} or exists
        (select 1 from unnest(used_keys) k where k like 'companion-color:%' and k<>'companion-color:default'))`);
    await tx.execute(
      sql`update exports set revoked_at=clock_timestamp(),body=null where user_id=${user} and revoked_at is null`
    );
  }
  const updated = await tx.execute(sql`update relations set agent_profile=${JSON.stringify(next)}::jsonb,
    agent_version=agent_version+1 where user_id=${user} and agent_version=${version}`);
  if (!updated.rowCount) throw new Denied(409);
  return readAgent(tx, user);
}
