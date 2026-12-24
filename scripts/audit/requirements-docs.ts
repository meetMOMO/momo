import { marked, type Token, type Tokens } from 'marked';
import { parse } from 'yaml';
import { z } from 'zod';

const statuses = ['Backlog', 'In Progress', 'In Review', 'Blocked', 'Deferred', 'Done'] as const;
const storyId = z.string().regex(/^MOMO-US-\d{3}$/);
const epicId = z.string().regex(/^MOMO-EPIC-\d{3}$/);
const title = z
  .string()
  .trim()
  .min(1)
  .regex(/^[^|\r\n]+$/);
const epicSchema = z.strictObject({ id: epicId, title });
const storySchema = z.strictObject({
  id: storyId,
  title,
  epic: epicId,
  status: z.enum(statuses),
  priority: z.enum(['Critical', 'High', 'Medium', 'Low']),
  created: z.iso.date(),
  updated: z.iso.date(),
  tags: z.array(z.string().min(1)),
  dependsOn: z.array(storyId),
  // R16：安全与隐私相关的 AC 编号，标 ✅ 前须有具名人员签字。
  signoff: z.array(z.number().int().positive()),
  blockedBy: title.optional()
});

interface Criterion {
  expected: string;
  status: string;
  signoff: boolean;
}

function calendarDate(text: string) {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** 统一全角、组合字符和零宽字符，并解码 HTML 实体，比较时不受写法影响。 */
function normalize(text: string) {
  return text
    .replace(/&#x([0-9a-f]+);/giu, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&[a-z][a-z0-9]*;/giu, ' ')
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '');
}

/** 单元格的可见文字。omitRefs 时去掉链接、图片、行内代码和删除线，签字只能写在正文里。 */
function visibleText(tokens: Token[], parser: InstanceType<typeof marked.Parser>, omitRefs: boolean): string {
  const refs = ['link', 'image', 'codespan', 'del'];
  const text = tokens
    .map(t => {
      if (omitRefs && refs.includes(t.type)) return ' ';
      if (t.type === 'html') return '';
      if ('tokens' in t && t.tokens) return visibleText(t.tokens, parser, omitRefs);
      return parser.parseInline([t], parser.textRenderer);
    })
    .join('');
  return normalize(text);
}

/** 去掉全部空白后的「工程预审」，繁体也算。start 时只看开头，忽略前面的符号和编号。 */
function preReviewed(text: string, start: boolean) {
  return (start ? /^[^\p{L}]*工程[预預][审審]/u : /工程[预預][审審]/u).test(text.replace(/\s+/gu, ''));
}

const signerRoles = ['安全负责人', '隐私负责人', '数据负责人'];

/**
 * owners.md「## 角色」下第一张表（表头为 角色、谁）中，安全、隐私、数据负责人一行「谁」栏里的名字。
 * 多个名字用顿号、逗号、分号、斜线或换行分隔，待填时为空，任何签字都不成立。
 */
function readSigners(owners: string | undefined, errors: string[]) {
  const signers = new Set<string>();
  if (owners === undefined) return signers;
  const tokens = marked.lexer(owners);
  const heading = tokens.findIndex(t => t.type === 'heading' && t.depth === 2 && t.text.trim() === '角色');
  const section = heading < 0 ? [] : tokens.slice(heading + 1);
  const end = section.findIndex(t => t.type === 'heading' && t.depth <= 2);
  const table = (end < 0 ? section : section.slice(0, end)).find(t => t.type === 'table') as Tokens.Table | undefined;
  const parser = new marked.Parser();
  const cell = (c: Tokens.TableCell) =>
    visibleText(
      c.tokens.map(t =>
        t.type === 'html' && /^<br\s*\/?>$/iu.test(t.text.trim()) ? { ...t, type: 'text', text: '、' } : t
      ),
      parser,
      false
    ).trim();
  if (!table || table.header.slice(0, 2).map(cell).join('/') !== '角色/谁') {
    errors.push('owners.md 的「## 角色」下缺少表头为「角色 | 谁」的表，签字无从核对');
    return signers;
  }
  for (const role of signerRoles) {
    const rows = table.rows.filter(row => cell(row[0]!) === role);
    if (rows.length !== 1) errors.push(`owners.md 角色表中「${role}」应正好一行`);
    for (const row of rows) {
      for (const name of cell(row[1]!).split(/[、,，;；/\n]/u)) {
        const person = name.trim().replace(/\s+/gu, ' ');
        if (person && !/^(?:待|—|-)/u.test(person)) signers.add(person);
      }
    }
  }
  return signers;
}

interface SignoffRule {
  numbers: Set<number>;
  signers: Set<string>;
  from: string;
  to: string;
}

/** 每处「签字：」都要是「签字：姓名，YYYY-MM-DD」，姓名在负责人表里，日期在故事的 created 与 updated 之间。 */
function signed(text: string, rule: SignoffRule) {
  const marks = [...text.matchAll(/签字[：:]/gu)];
  return (
    marks.length > 0 &&
    marks.every(mark => {
      const found = /^签字[：:]\s*([^，,；;。|：:\n]+?)\s*[，,]\s*(\d{4}-\d{2}-\d{2})(?!\d)/u.exec(
        text.slice(mark.index)
      );
      if (!found) return false;
      const [, name, date] = found as unknown as [string, string, string];
      return rule.signers.has(name.replace(/\s+/gu, ' ')) && calendarDate(date) && date >= rule.from && date <= rule.to;
    })
  );
}

type Story = z.infer<typeof storySchema> & { path: string; criteria: Criterion[] };
type Epic = z.infer<typeof epicSchema> & { path: string };

function readCriteria(body: string, rule: SignoffRule): Criterion[] {
  const tokens = marked.lexer(body);
  const headings = tokens.filter(t => t.type === 'heading' && t.depth === 2 && t.text === '验收标准');
  if (headings.length !== 1) throw new Error('需要一个「## 验收标准」章节');
  const tables: Tokens.Table[] = [];
  for (const token of tokens.slice(tokens.indexOf(headings[0]!) + 1)) {
    if (token.type === 'heading' && token.depth <= 2) break;
    if (token.type === 'table') tables.push(token as Tokens.Table);
  }
  const table = tables[0];
  if (
    tables.length !== 1 ||
    !table?.rows.length ||
    table.header.map(c => c.text).join('/') !== '#/前置条件/操作/预期结果/状态/证据'
  ) {
    throw new Error('需要一张非空的验收标准表，请对照 story.template.md');
  }
  const parser = new marked.Parser();
  return table.rows.map((row, i) => {
    const [number, given, action, expected, status, evidence] = row.map(cell => cell.text.trim());
    if (number !== String(i + 1) || !given || !action || !expected || !status || !['⬜', '⚠️', '✅'].includes(status)) {
      throw new Error(`AC#${i + 1} 编号不连续、内容缺失或状态无效`);
    }
    if (
      status === '✅' &&
      !row[5]?.tokens.some(
        t =>
          (t.type === 'link' && t.href && t.href !== '#') || (t.type === 'codespan' && /^(pnpm|node) .+/.test(t.text))
      )
    ) {
      throw new Error(`AC#${i + 1} 缺少证据链接或复验命令，当前为 ${evidence || '空'}`);
    }
    const signoff = rule.numbers.has(i + 1);
    const shown = visibleText(row[5]!.tokens, parser, false);
    if (preReviewed(shown, true) && status === '✅') throw new Error(`AC#${i + 1} 的证据是工程预审，不能标 ✅`);
    if (preReviewed(shown, false) && !signoff)
      throw new Error(`AC#${i + 1} 的证据提到工程预审，应列入 signoff 等具名签字`);
    if (status === '✅' && signoff && !signed(visibleText(row[5]!.tokens, parser, true), rule)) {
      throw new Error(
        `AC#${i + 1} 属安全或隐私验收，✅ 需要具名人员签字。在证据正文写「签字：姓名，YYYY-MM-DD」，姓名须在 owners.md 安全、隐私或数据负责人的「谁」栏，日期不早于 created、不晚于 updated`
      );
    }
    // 矩阵与故事的相对路径不同，保留链接文字，读者从 AC 编号进入原文。
    return { expected: parser.parseInline(row[3]!.tokens, parser.textRenderer), status, signoff };
  });
}

function parseEntry(path: string, text: string, signers: Set<string>): Story | Epic {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!match) throw new Error('缺少 YAML frontmatter');
  const data: unknown = parse(match[1]!);
  if (path.startsWith('epics/')) {
    const epic = epicSchema.parse(data);
    if (path !== `epics/${epic.id}.md`) throw new Error(`文件名应为 ${epic.id}.md`);
    return { ...epic, path };
  }
  const story = storySchema.parse(data);
  if (!new RegExp(`^stories/[a-z][a-z0-9-]*/${story.id}-[a-z0-9]+(?:-[a-z0-9]+)*\\.md$`).test(path)) {
    throw new Error(`路径应为 stories/<domain>/${story.id}-<slug>.md`);
  }
  if (story.created > story.updated) throw new Error('updated 早于 created');
  if (['Blocked', 'Deferred'].includes(story.status) !== Boolean(story.blockedBy))
    throw new Error('Blocked 和 Deferred 状态要填写 blockedBy，其他状态不填');
  if (new Set(story.dependsOn).size !== story.dependsOn.length) throw new Error('dependsOn 重复');
  if (story.signoff.some((n, i) => i > 0 && n <= story.signoff[i - 1]!))
    throw new Error('signoff 应为递增且不重复的 AC 编号');
  const rule = { numbers: new Set(story.signoff), signers, from: story.created, to: story.updated };
  const criteria = readCriteria(text.slice(match[0].length), rule);
  if (story.signoff.some(n => n > criteria.length)) throw new Error('signoff 中的 AC 编号超出验收表');
  return { ...story, path, criteria };
}

function checkDependencies(stories: Map<string, Story>, errors: string[]) {
  const checked = new Set<string>();
  function visit(story: Story, chain: string[]) {
    if (checked.has(story.id)) return;
    if (chain.includes(story.id)) {
      errors.push(`循环依赖 ${[...chain, story.id].join(' → ')}`);
      return;
    }
    for (const id of story.dependsOn) {
      const dep = stories.get(id);
      if (!dep) errors.push(`${story.path} 缺少前置故事 ${id}`);
      else visit(dep, [...chain, story.id]);
      if (dep?.status === 'Deferred' && story.status !== 'Deferred')
        errors.push(`${story.path} 的前置故事 ${id} 已暂缓，请去掉这个前置或一起暂缓`);
    }
    const passed = story.criteria.every(ac => ac.status === '✅');
    const ready = story.dependsOn.every(id => stories.get(id)?.status === 'Done');
    if (story.status === 'Done' && !(passed && ready))
      errors.push(`${story.path} Done 需要全部 AC 通过且前置故事均为 Done`);
    if (story.status === 'In Review' && passed && ready) errors.push(`${story.path} 已满足 Done 条件，请同步状态`);
    checked.add(story.id);
  }
  for (const story of stories.values()) visit(story, []);
}

/** 输入路径相对 requirements/。只解析故事和史诗，签字人取自 owners.md，模板及评审记录不参与统计。 */
export function readRequirements(documents: Map<string, string>) {
  const errors: string[] = [];
  const epics = new Map<string, Epic>();
  const stories = new Map<string, Story>();
  const signers = readSigners(documents.get('owners.md'), errors);
  for (const [path, text] of documents) {
    if (!/^(stories|epics)\//.test(path) || ['stories/story.template.md', 'epics/epic.template.md'].includes(path))
      continue;
    try {
      const entry = parseEntry(path, text, signers);
      if (stories.has(entry.id) || epics.has(entry.id)) throw new Error(`编号重复 ${entry.id}`);
      if ('criteria' in entry) stories.set(entry.id, entry);
      else epics.set(entry.id, entry);
    } catch (error) {
      errors.push(`${path} ${error instanceof Error ? error.message : error}`);
    }
  }
  if (stories.size === 0) errors.push('没有可统计的用户故事');
  for (const story of stories.values()) {
    if (!epics.has(story.epic)) errors.push(`${story.path} 缺少史诗 ${story.epic}`);
  }
  checkDependencies(stories, errors);
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
  return { errors, epics: [...epics.values()].sort(byId), stories: [...stories.values()].sort(byId) };
}

const generated = '> 由 `pnpm audit:requirements:update` 生成。请修改故事或史诗源文件。';

function unfinishedSummary(stories: Story[]) {
  const deferred = stories.filter(s => s.status === 'Deferred');
  const open = stories.filter(s => s.status !== 'Done' && s.status !== 'Deferred');
  const openIds = new Set(open.map(s => s.id));
  const criteria = open.flatMap(s => s.criteria);
  const untested = criteria.filter(ac => ac.status === '⬜').length;
  const review = criteria.filter(ac => ac.status === '⚠️').length;
  const signoff = criteria.filter(ac => ac.signoff && ac.status !== '✅').length;
  const groups = Object.groupBy(open, s =>
    s.status === 'In Review' && s.criteria.every(ac => ac.status === '✅') ? 'waiting' : s.status
  );
  const rows = [
    ['待开发', 'Backlog'],
    ['开发中', 'In Progress'],
    ['待验收', 'In Review'],
    ['仅等前置', 'waiting'],
    ['已阻塞', 'Blocked']
  ] as const;
  const lines = [
    '',
    '## 未完成需求',
    '',
    `共 ${open.length} 条未完成故事 · ⬜ 未验收 ${untested} 项 AC · ⚠️ 待复核 ${review} 项 AC · 两者中待具名签字 ${signoff} 项`,
    '',
    '| 阶段 | 条数 | 故事编号（括号内为尚未完成的直接前置） |',
    '| --- | --- | --- |'
  ];
  for (const [label, key] of rows) {
    const items = (groups[key] ?? []).map(story => {
      const link = `[${story.id.slice(-3)}](${story.path})`;
      if (key !== 'waiting') return link;
      const deps = story.dependsOn.filter(id => openIds.has(id)).sort();
      return `${link}（${deps.map(id => id.slice(-3)).join('、')}）`;
    });
    lines.push(`| ${label} | ${items.length} | ${items.join('、') || '—'} |`);
  }
  if (deferred.length)
    lines.push(
      '',
      `另有 ${deferred.length} 条已暂缓，不计入上面的数字：${deferred.map(s => `[${s.id.slice(-3)}](${s.path})`).join('、')}`
    );
  return lines;
}

export function renderViews({ stories, epics }: ReturnType<typeof readRequirements>) {
  const counts = statuses.map(status => `${status} ${stories.filter(s => s.status === status).length}`);
  const overview = ['# 状态总览', '', generated, '', `共 ${stories.length} 条故事 · ${counts.join(' · ')}`];
  overview.push(...unfinishedSummary(stories));
  const matrix = [
    '# 能力矩阵',
    '',
    generated,
    '',
    '⬜ 未验收 · ⚠️ 待复核 · ✅ 有验收证据。安全或隐私验收标「须签字」，有具名人员签字后才能标 ✅，签过的标「已签字」。点击编号查看用例及证据。'
  ];
  for (const epic of epics) {
    const heading = ['', `## ${epic.id}`, '', `[${epic.title}](${epic.path})`, ''];
    overview.push(
      ...heading,
      '| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |',
      '| --- | --- | --- | --- | --- | --- |'
    );
    matrix.push(...heading, '| 验收项 | 预期结果 | 验收 |', '| --- | --- | --- |');
    for (const story of stories.filter(s => s.epic === epic.id)) {
      const passed = story.criteria.filter(ac => ac.status === '✅').length;
      const deps = [...story.dependsOn, story.blockedBy].filter(Boolean).join('、') || '—';
      overview.push(
        `| [${story.id} ${story.title}](${story.path}) | ${story.priority} | ${story.status} | ${passed}/${story.criteria.length} | ${deps} | ${story.updated} |`
      );
      story.criteria.forEach((ac, i) => {
        matrix.push(
          `| [${story.id} AC#${i + 1}](${story.path}#验收标准) | ${ac.expected.replaceAll('|', '\\|')} | ${ac.status}${ac.signoff ? (ac.status === '✅' ? '（已签字）' : '（须签字）') : ''} |`
        );
      });
    }
  }
  return new Map([
    ['status-overview.md', overview.join('\n') + '\n'],
    ['capability-matrix.md', matrix.join('\n') + '\n']
  ]);
}
