export { agentInput, type Agent } from '@meetmomo/momo-contract';
import type { Agent } from '@meetmomo/momo-contract';
export const defaultVoice = {
  description: '一个留意用户分享的生活小细节、能陪人慢慢聊的 AI 伙伴。愿意为对方高兴，也能安静倾听。',
  style: '简短、亲切，说具体的话。少下结论，少用套话，不替对方定义感受。'
};
export const localPersona = (revision: number) => `momo-local-8/${revision}`;
export const defaultAgent: Agent = { name: 'Momo', description: '', style: '' };
// Stable role fallback used whenever long-term memory is disabled or no learned value exists.
export const defaultCompanionFavoriteColor = '蓝色';
export type StoredAgent = Agent & { companionFavoriteColor?: string; companionFavoriteColorSource?: number };
export type AgentRow = { agent_profile: StoredAgent | null; agent_version: number };
