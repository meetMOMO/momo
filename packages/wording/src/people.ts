import type { MemoryProposal, RelationType, TraitCategory } from '@meetmomo/momo-contract';

export const peopleCopy = {
  'zh-CN': {
    relations: {
      father: '爸爸',
      mother: '妈妈',
      partner: '伴侣',
      child: '孩子',
      sibling: '兄弟姐妹',
      grandparent: '祖辈',
      relative: '亲戚',
      friend: '朋友',
      ex: '前任',
      colleague: '同事',
      manager: '上司',
      report: '下属',
      classmate: '同学',
      teacher: '老师',
      roommate: '室友',
      neighbor: '邻居',
      pet: '宠物'
    } satisfies Record<RelationType, string>,
    categories: {
      routine: '作息',
      living: '生活方式',
      diet: '饮食口味',
      work_style: '工作学习方式'
    } satisfies Record<TraitCategory, string>,
    factNames: {
      city: '居住地',
      housing: '找房近况',
      name: '称呼',
      preference: '个人偏好',
      color: '喜欢的颜色',
      job: '求职近况'
    },
    personKind: '身边的人',
    aliasKind: '补充称呼',
    endKind: '关系变化',
    traitKind: '生活习惯',
    // “说错了，是……” before the user agreed to it (MOMO-US-119).
    correctionKind: '更正',
    corrected: (what: string, before: string, after: string) => `${what}从「${before}」改成「${after}」`,
    unnamed: '未命名',
    aliases: '我如何称呼',
    profile: '人物资料',
    personName: '姓名',
    favoriteColor: '喜欢的颜色',
    favoriteColorPlaceholder: '例如：深蓝色',
    noProfile: '未记录',
    ended: '已结束',
    uncertain: '超过半年没提到，暂不使用',
    sources: (list: number[]) => `来源消息 ${list.map(n => `#${n}`).join('、')}`,
    manualSource: '用户手动添加',
    viewConversation: '查看来源会话',
    people: '身边的人',
    pets: '宠物',
    graph: '关系图谱',
    me: '我',
    noPeople: '还没有确认过的人。开启后，它会在你提到家人、朋友或同事时提出候选，由你确认。',
    rename: '改名',
    addAlias: '添加我对他的称呼',
    removeAlias: (alias: string) => `移除称呼「${alias}」`,
    mergeInto: '合并到…',
    merge: '合并',
    end: '标记关系已结束',
    withdraw: '停用',
    forget: '删除这个人',
    forgetTrait: '删除这条习惯',
    save: '保存',
    endedChange: '关系已结束',
    about: '关于我',
    aboutHint: '这里只显示已确认的内容，与导出文件一致。展开可查看来源。',
    aboutFacts: '资料',
    aboutEvents: '安排',
    aboutHabits: '交流习惯',
    aboutPeople: '身边的人',
    aboutTraits: '生活习惯',
    habitText: '分享日常时不以问题结尾',
    edit: '去修改',
    nothing: '还没有已确认的记忆。',
    localVoiceBound: '本机已关联声纹'
  },
  en: {
    relations: {
      father: 'father',
      mother: 'mother',
      partner: 'partner',
      child: 'child',
      sibling: 'sibling',
      grandparent: 'grandparent',
      relative: 'relative',
      friend: 'friend',
      ex: 'ex-partner',
      colleague: 'colleague',
      manager: 'manager',
      report: 'direct report',
      classmate: 'classmate',
      teacher: 'teacher',
      roommate: 'roommate',
      neighbor: 'neighbor',
      pet: 'pet'
    } satisfies Record<RelationType, string>,
    categories: {
      routine: 'Routine',
      living: 'Living situation',
      diet: 'Food',
      work_style: 'Work or study'
    } satisfies Record<TraitCategory, string>,
    factNames: {
      city: 'City',
      housing: 'Housing search',
      name: 'Name',
      preference: 'Personal preference',
      color: 'Favorite color',
      job: 'Job search'
    },
    personKind: 'Person',
    aliasKind: 'Another name',
    endKind: 'Relationship change',
    traitKind: 'Habit',
    correctionKind: 'Correction',
    corrected: (what: string, before: string, after: string) => `${what}from “${before}” to “${after}”`,
    unnamed: 'Unnamed',
    aliases: 'How I address them',
    profile: 'Profile',
    personName: 'Name',
    favoriteColor: 'Favorite color',
    favoriteColorPlaceholder: 'For example, navy blue',
    noProfile: 'Not recorded',
    ended: 'Ended',
    uncertain: 'Not mentioned for six months, not used for now',
    sources: (list: number[]) => `Source messages ${list.map(n => `#${n}`).join(', ')}`,
    manualSource: 'Added by you',
    viewConversation: 'View source',
    people: 'People in my life',
    pets: 'Pets',
    graph: 'Relationship graph',
    me: 'Me',
    noPeople:
      'No confirmed people yet. When this is on, it suggests family, friends or colleagues you mention, and you decide.',
    rename: 'Rename',
    addAlias: 'Add a name I use',
    removeAlias: (alias: string) => `Remove “${alias}”`,
    mergeInto: 'Merge into…',
    merge: 'Merge',
    end: 'End relationship',
    withdraw: 'Stop using',
    forget: 'Delete this person',
    forgetTrait: 'Delete this habit',
    save: 'Save',
    endedChange: 'relationship ended',
    about: 'About me',
    aboutHint: 'Only confirmed memories appear here and in your export. Expand an item to see its sources.',
    aboutFacts: 'Details',
    aboutEvents: 'Plans',
    aboutHabits: 'Conversation habits',
    aboutPeople: 'People',
    aboutTraits: 'Habits',
    habitText: 'No question at the end when I share everyday moments',
    edit: 'Edit',
    nothing: 'No confirmed memories yet.',
    localVoiceBound: 'Local voice bound'
  }
} as const;

type Text = (typeof peopleCopy)['zh-CN'] | (typeof peopleCopy)['en'];

// One line for a person, a trait or a correction on the review list.
export function describeUnderstanding(c: MemoryProposal, text: Text) {
  if (c.kind === 'trait') {
    const t = c.proposal;
    return { kind: text.traitKind, describe: t ? `${text.categories[t.category]}：${t.value}` : '' };
  }
  if (c.kind === 'correction') {
    const p = c.proposal;
    if (!p) return { kind: text.correctionKind, describe: '' };
    const value = (it: string) => (p.field === 'relation' ? text.relations[it as keyof Text['relations']] : it);
    // A name or a sentence is its own label.
    const what = p.field === 'date' || p.field === 'relation' ? `${p.label} · ` : '';
    return { kind: text.correctionKind, describe: text.corrected(what, value(p.before), value(p.after)) };
  }
  if (c.kind !== 'person' || !c.proposal) return undefined;
  const p = c.proposal;
  if ('action' in p) {
    const who = `${p.name ?? text.unnamed}（${text.relations[p.relation]}）`;
    return p.action === 'alias'
      ? { kind: text.aliasKind, describe: `${who} · ${p.alias}` }
      : p.action === 'profile'
        ? { kind: text.profile, describe: `${who} · ${text.favoriteColor}：${p.favoriteColor}` }
        : { kind: text.endKind, describe: `${who} · ${text.endedChange}` };
  }
  return {
    kind: text.personKind,
    describe: `${p.name ?? p.aliases[0] ?? text.unnamed}（${text.relations[p.relation]}）${p.aliases.length ? ` · ${text.aliases}：${p.aliases.join('、')}` : ''}${p.profile?.favoriteColor ? ` · ${text.favoriteColor}：${p.profile.favoriteColor}` : ''}`
  };
}
