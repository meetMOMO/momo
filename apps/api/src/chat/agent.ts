import { sql, type Transaction } from '@meetmomo/momo-database';
import { z } from 'zod';
import { Denied } from './store.js';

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
export type Agent = Omit<z.infer<typeof agentInput>, 'version'>;
export const defaultVoice = {
  description: '一个留意用户分享的生活小细节、能陪人慢慢聊的 AI 伙伴。愿意为对方高兴，也能安静倾听。',
  style: '简短、亲切，说具体的话。少下结论，少用套话，不替对方定义感受。'
};
export const localPersona = (revision: number) => `momo-local-5/${revision}`;
export const defaultAgent: Agent = { name: 'Momo', description: '', style: '' };
export type AgentRow = { agent_profile: Agent | null; agent_version: number };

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
