import { z } from 'zod';
import { sql, type Transaction } from '@meetmomo/momo-database';
import { agentInput, defaultAgent, type AgentRow } from '@meetmomo/momo-core';
import { Denied } from './store.js';

export { agentInput, defaultAgent, localPersona, type Agent, type AgentRow } from '@meetmomo/momo-core';

export async function readAgent(tx: Transaction, user: string) {
  const [row] = (
    await tx.execute<AgentRow>(sql`select agent_profile,agent_version from relations where user_id=${user}`)
  ).rows;
  if (!row) throw new Denied(401);
  return { ...(row.agent_profile ?? defaultAgent), version: row.agent_version };
}

export async function saveAgent(tx: Transaction, user: string, { version, ...profile }: z.infer<typeof agentInput>) {
  // A profile edit must invalidate an in-flight generation, without advancing emotional state.
  const updated = await tx.execute(sql`update relations set agent_profile=${JSON.stringify(profile)}::jsonb,
    agent_version=agent_version+1 where user_id=${user} and agent_version=${version}`);
  if (!updated.rowCount) throw new Denied(409);
  return { ...profile, version: version + 1 };
}
