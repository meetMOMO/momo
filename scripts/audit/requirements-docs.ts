import { marked, type Tokens } from 'marked';
import { parse } from 'yaml';
import { z } from 'zod';

const statuses = ['Backlog', 'In Progress', 'In Review', 'Blocked', 'Done'] as const;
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
  blockedBy: title.optional()
});

interface Criterion {
  expected: string;
  status: string;
}

type Story = z.infer<typeof storySchema> & { path: string; criteria: Criterion[] };
type Epic = z.infer<typeof epicSchema> & { path: string };

function readCriteria(body: string): Criterion[] {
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
    // 矩阵与故事的相对路径不同，保留链接文字，读者从 AC 编号进入原文。
    return { expected: parser.parseInline(row[3]!.tokens, parser.textRenderer), status };
  });
}

function parseEntry(path: string, text: string): Story | Epic {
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
  if ((story.status === 'Blocked') !== Boolean(story.blockedBy)) throw new Error('仅 Blocked 状态应填写 blockedBy');
  if (new Set(story.dependsOn).size !== story.dependsOn.length) throw new Error('dependsOn 重复');
  const criteria = readCriteria(text.slice(match[0].length));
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

/** 输入路径相对 requirements/。只解析故事和史诗，模板及评审记录不参与统计。 */
export function readRequirements(documents: Map<string, string>) {
  const errors: string[] = [];
  const epics = new Map<string, Epic>();
  const stories = new Map<string, Story>();
  for (const [path, text] of documents) {
    if (!/^(stories|epics)\//.test(path) || ['stories/story.template.md', 'epics/epic.template.md'].includes(path))
      continue;
    try {
      const entry = parseEntry(path, text);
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
  const open = stories.filter(s => s.status !== 'Done');
  const openIds = new Set(open.map(s => s.id));
  const criteria = open.flatMap(s => s.criteria);
  const untested = criteria.filter(ac => ac.status === '⬜').length;
  const review = criteria.filter(ac => ac.status === '⚠️').length;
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
    `共 ${open.length} 条未完成故事 · ⬜ 未验收 ${untested} 项 AC · ⚠️ 待复核 ${review} 项 AC`,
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
  return lines;
}

export function renderViews({ stories, epics }: ReturnType<typeof readRequirements>) {
  const counts = statuses.map(status => `${status} ${stories.filter(s => s.status === status).length}`);
  const overview = ['# 状态总览', '', generated, '', `共 ${stories.length} 条故事 · ${counts.join(' · ')}`];
  overview.push(...unfinishedSummary(stories));
  const matrix = ['# 能力矩阵', '', generated, '', '⬜ 未验收 · ⚠️ 待复核 · ✅ 有验收证据。点击编号查看用例及证据。'];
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
          `| [${story.id} AC#${i + 1}](${story.path}#验收标准) | ${ac.expected.replaceAll('|', '\\|')} | ${ac.status} |`
        );
      });
    }
  }
  return new Map([
    ['status-overview.md', overview.join('\n') + '\n'],
    ['capability-matrix.md', matrix.join('\n') + '\n']
  ]);
}
