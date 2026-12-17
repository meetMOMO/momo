// Only the trial's confirmed facts belong here. Reviewer output is never memory text.
export type AuthorizedProfile = Readonly<{
  name: string;
  hobby: string;
  questionPreference?: 'fewer';
}>;

const habit =
  '已确认的长期交流偏好：用户随口分享生活小事、没有其他请求时，回应一个具体细节就停下，不主动追问。用户明确请你提问时，只问一个贴合当前细节的具体问题。此规则适用于中文和英文。\nConfirmed long-term conversation preference: when the user casually shares an everyday moment without another request, respond to one concrete detail and stop without a follow-up question. If the user explicitly asks you to ask a question, ask exactly one specific question about the current detail. This rule applies in both Chinese and English.';

// The name is available for optional address. Only profile recall needs the hobby.
// Both sharing and invited follow-ups use the same conversation preferences.
export function humanMemory(profile: AuthorizedProfile, task: 'profile-recall' | 'conversation') {
  const identity = `用户叫${profile.name}`;
  if (task === 'profile-recall') return `${identity}，喜欢${profile.hobby}。`;
  return profile.questionPreference === 'fewer' ? `${identity}。\n${habit}` : `${identity}。`;
}
