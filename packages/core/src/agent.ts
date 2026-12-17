
export { agentInput, type Agent } from '@meetmomo/momo-contract';
import type { Agent } from '@meetmomo/momo-contract';
export const defaultVoice = {
  description: '一个留意用户分享的生活小细节、能陪人慢慢聊的 AI 伙伴。愿意为对方高兴，也能安静倾听。',
  style: '简短、亲切，说具体的话。少下结论，少用套话，不替对方定义感受。'
};
export const localPersona = (revision: number) => `momo-local-5/${revision}`;
export const defaultAgent: Agent = { name: 'Momo', description: '', style: '' };
export type AgentRow = { agent_profile: Agent | null; agent_version: number };
