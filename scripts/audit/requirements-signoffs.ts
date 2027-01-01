import { posix } from 'node:path';
import { marked, type Token, type Tokens } from 'marked';
import type { Story } from './requirements-docs.ts';

// D-33: who signs the safety and privacy criteria, which control area each belongs to, and which signatures count.

/** The plan holds the only list of areas. It is read from there, so no second copy can drift away from it. */
const plan = 'plans/2026-12-25-stage-0-decisions.md';
const admission = 'MOMO-US-206';
/** D-31: people are invited from here only. Another region takes another decision. */
const homeRegion = '中国大陆';

const itemRoles = ['安全负责人', '隐私负责人', '数据负责人'];
const areaRoles = new Map([
  ['安全', ['安全负责人']],
  ['隐私', ['隐私负责人']],
  ['数据', ['数据负责人']],
  ['四方', ['产品负责人', '安全负责人', '隐私负责人', '技术负责人']]
]);

export function calendarDate(text: string) {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** One form for full width, combined and zero width characters and HTML entities, so the way of writing never matters. */
export function normalize(text: string) {
  return text
    .replace(/&#x([0-9a-f]+);/giu, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&[a-z][a-z0-9]*;/giu, ' ')
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '');
}

/** What a reader sees. omitRefs drops links, images, inline code and struck text: a signature stands in plain text. */
export function visibleText(tokens: Token[], parser: InstanceType<typeof marked.Parser>, omitRefs: boolean): string {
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

/** The cells of the first table below a heading, or undefined when it does not start with these columns. */
function tableBelow(text: string, depth: number, title: string, columns: string[]) {
  const tokens = marked.lexer(text);
  const heading = tokens.findIndex(t => t.type === 'heading' && t.depth === depth && t.text.trim() === title);
  const section = heading < 0 ? [] : tokens.slice(heading + 1);
  const end = section.findIndex(t => t.type === 'heading' && t.depth <= depth);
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
  if (!table || table.header.slice(0, columns.length).map(cell).join('/') !== columns.join('/')) return;
  return table.rows.map(row => row.map(cell));
}

/** The names of owners.md by role. Several names are split by 、 and the like. A role still to be filled has none. */
export function readPeople(owners: string | undefined, errors: string[]) {
  const people = new Map<string, Set<string>>();
  if (owners === undefined) return people;
  const rows = tableBelow(owners, 2, '角色', ['角色', '谁']);
  if (!rows) {
    errors.push('owners.md 的「## 角色」下缺少表头为「角色 | 谁」的表，签字无从核对');
    return people;
  }
  for (const role of new Set([...itemRoles, ...[...areaRoles.values()].flat()])) {
    const found = rows.filter(row => row[0] === role);
    // Only an area with four signers asks for product and technology. Without a row nobody has the role.
    if (found.length !== 1 && (found.length || itemRoles.includes(role)))
      errors.push(`owners.md 角色表中「${role}」应正好一行`);
    const names = found
      .flatMap(row => row[1]!.split(/[、,，;；/\n]/u))
      .map(name => name.trim().replace(/\s+/gu, ' '))
      .filter(name => name && !/^(?:待|—|-)/u.test(name));
    people.set(role, new Set(names));
  }
  return people;
}

/** Who may sign a single criterion in its evidence. */
export function itemSigners(people: Map<string, Set<string>>) {
  return new Set(itemRoles.flatMap(role => [...(people.get(role) ?? [])]));
}

interface Area {
  name: string;
  roles: string[];
  look: string;
  /** How many criteria the signer has to look at one by one. */
  needed: number;
  ids: string[];
}

function readAreas(text: string | undefined, errors: string[]) {
  const columns = ['控制域', '谁签', '怎么看', '项数', '包含的验收项'];
  const rows = tableBelow(text ?? '', 3, '控制域和签字人', columns);
  if (!rows) errors.push(`${plan} 的「### 控制域和签字人」下缺少表头为「${columns.join(' | ')}」的表`);
  const areas = new Map<string, Area>();
  for (const [name = '', who = '', look = '', count, list = ''] of rows ?? []) {
    const fail = (message: string) => errors.push(`${plan} 控制域「${name}」${message}`);
    if (!name || areas.has(name)) fail('没有名字或写了两次');
    const ids = list.split('、').flatMap(part => {
      const found = /^(\d{3}) ([1-9]\d*(?:·[1-9]\d*)*)$/u.exec(part.trim());
      if (!found) fail(`的「${part.trim()}」应写成「001 1·4」这样`);
      return found ? found[2]!.split('·').map(number => `${found[1]}.${number}`) : [];
    });
    const roles = areaRoles.get(who);
    if (!roles) fail(`的「谁签」应是 ${[...areaRoles.keys()].join('、')} 之一`);
    if (count !== String(ids.length)) fail(`的项数写的是 ${count}，实际列了 ${ids.length} 项`);
    // D-33: a third of the area, at least three, and everything when there are no more than three.
    const sample = Math.min(ids.length, Math.max(3, Math.ceil(ids.length / 3)));
    const wanted = sample === ids.length ? '全看' : `抽查 ${sample} 项`;
    if (look !== '逐项' && look !== wanted) fail(`有 ${ids.length} 项，「怎么看」应写「${wanted}」或「逐项」`);
    areas.set(name, { name, roles: roles ?? [], look, needed: look === '逐项' ? ids.length : sample, ids });
  }
  return [...areas.values()];
}

/** The criteria to sign before the first real person is invited: story 206 and everything it depends on. */
function admissionIds(stories: Map<string, Story>) {
  const seen = new Set<string>();
  function visit(id: string) {
    const story = stories.get(id);
    if (!story || seen.has(id)) return;
    seen.add(id);
    story.dependsOn.forEach(visit);
  }
  visit(admission);
  return [...seen].sort().flatMap(id => stories.get(id)!.signoff.map(number => `${id.slice(-3)}.${number}`));
}

function compareAreas(areas: Area[], wanted: string[], errors: string[]) {
  const home = new Map<string, string>();
  for (const area of areas) {
    for (const id of area.ids) {
      if (home.has(id)) errors.push(`${plan} 验收项 ${id} 归了两次，在「${home.get(id)}」和「${area.name}」`);
      else if (!wanted.includes(id))
        errors.push(`${plan} 「${area.name}」里的 ${id} 不在准入 206 和它前置故事的 signoff 里`);
      home.set(id, area.name);
    }
  }
  for (const id of wanted) if (!home.has(id)) errors.push(`${plan} 验收项 ${id} 没有归进任何控制域`);
}

interface Sheet {
  version: string;
  models: string;
  area: string;
  signer: string;
  date: string;
  looked: string[];
  unseen: string[];
  doubts: string[];
  passed: boolean;
}

const fields = [
  ...['版本', '地区', '模型', '控制域', '签字人', '日期'],
  ...['逐项看过', '没有单独看', '没有通过或有疑问的', '结论']
];

function readIds(label: string, value: string) {
  const [, list, count] = /^(.*?)\s*(?:\((\d+) ?项\))?$/su.exec(value)!;
  const ids = list === '无' ? [] : list!.split(/[、,;\s]+/u).filter(Boolean);
  // Only numbers: a reason belongs into the story, and a sheet holds no personal data besides the name.
  const wrong = ids.find(id => !/^\d{3}\.[1-9]\d*$/u.test(id));
  if (wrong) throw new Error(`「${label}」里的「${wrong}」不是验收项编号，应写成「001.8、017.7」这样，没有就写「无」`);
  if (count && Number(count) !== ids.length) throw new Error(`「${label}」写着 ${count} 项，实际列了 ${ids.length} 项`);
  return ids;
}

/** One sheet in the form the plan shows. What can never be right is an error, whether or not anything is marked ✅. */
function readSheet(path: string, code: string, areas: Area[], today: string): Sheet {
  const text = normalize(code);
  const marks = [...text.matchAll(new RegExp(`(?<=^|\\s)(${fields.join('|')})\\s*:`, 'gu'))];
  if (text.slice(0, marks[0]?.index).trim()) throw new Error('开头应是「版本：」');
  const values = new Map<string, string>();
  marks.forEach((mark, i) => {
    const value = text.slice(mark.index + mark[0].length, marks[i + 1]?.index);
    if (values.has(mark[1]!)) throw new Error(`「${mark[1]}」写了两次`);
    values.set(mark[1]!, value.trim().replace(/\s+/gu, ' '));
  });
  const field = (label: string, form: RegExp, hint: string) => {
    const value = values.get(label) ?? '';
    if (!value || /[<>]/u.test(value)) throw new Error(`「${label}」还没有填`);
    if (!form.test(value)) throw new Error(`「${label}」${hint}`);
    return value;
  };
  // A tag, because tags have an order. The commit that the server shows cannot tell the newer of two versions.
  const version = field('版本', /^v\d+\.\d+\.\d+$/u, '应写这个版本的 tag，像 v0.9.0 这样');
  if (path !== `signoffs/${version}.md`) throw new Error(`版本是 ${version}，文件应叫 signoffs/${version}.md`);
  field('地区', new RegExp(`^${homeRegion}$`, 'u'), `只能写${homeRegion}，见 D-31`);
  const models = field(
    '模型',
    /^[a-z0-9][\w.:@/+-]* \/ [a-z0-9][\w.:@/+-]*$/iu,
    '应写成「生成 / 安全检查」，写服务器上的模型名，像 qwen3:8b 这样。名字里没有空格，中间的斜线两边各空一格。还没选定就先不要签'
  );
  if (models.split(' / ').some(name => /^(?:tb[cd]|todo|none|null|n\/?a|unknown)$/iu.test(name)))
    throw new Error('「模型」还没有选定，选定以后再签');
  const area = field('控制域', /./u, '');
  if (!areas.some(a => a.name === area)) throw new Error(`没有叫「${area}」的控制域`);
  const date = field('日期', /^\d{4}-\d{2}-\d{2}$/u, '应写成 YYYY-MM-DD');
  if (!calendarDate(date)) throw new Error(`没有 ${date} 这一天`);
  // Left lying there, it would start to count by itself on that day.
  if (date > today) throw new Error(`${date} 还没到，应写签字当天`);
  const ids = (label: string) => readIds(label, field(label, /./u, ''));
  const looked = ids('逐项看过');
  // May stay empty: an item on neither line is noticed below.
  const unseen = values.get('没有单独看') ? ids('没有单独看') : [];
  const twice = [...looked, ...unseen].find((id, i, all) => all.indexOf(id) !== i);
  if (twice) throw new Error(`${twice} 写了两次`);
  return {
    version,
    models,
    area,
    signer: field('签字人', /./u, ''),
    date,
    looked,
    unseen,
    doubts: ids('没有通过或有疑问的'),
    passed: field('结论', /^不?通过$/u, '只能写「通过」或「不通过」') === '通过'
  };
}

/** A sheet that says something in its area does not hold. */
const objects = (sheet: Sheet) => !sheet.passed || sheet.doubts.length > 0;

const compareVersions = (a: Sheet, b: Sheet) => a.version.localeCompare(b.version, 'en', { numeric: true });

function readSheets(documents: Map<string, string>, areas: Area[], errors: string[], today: string) {
  const sheets: Sheet[] = [];
  for (const [path, text] of documents) {
    if (!path.startsWith('signoffs/')) continue;
    const tokens = marked.lexer(text).filter(t => t.type !== 'space');
    const blocks = tokens.filter(t => t.type === 'code') as Tokens.Code[];
    // A sheet typed as plain text would be skipped in silence, and its signer would think it counts.
    if (!blocks.length || tokens.some(t => !['heading', 'code'].includes(t.type)))
      errors.push(`${path} 只放标题和代码块，每个代码块是一份签字单`);
    const first = sheets.length;
    blocks.forEach((block, i) => {
      try {
        const sheet = readSheet(path, block.text, areas, today);
        sheets.push(sheet);
        if (sheet.models !== sheets[first]!.models) throw new Error('模型和前面的不一样，同一个版本只能有一种');
      } catch (error) {
        errors.push(`${path} 第 ${i + 1} 份：${error instanceof Error ? error.message : error}`);
      }
    });
  }
  // By day, then by version. Later ones replace earlier ones. Nobody can tell the order within a day, so there an objection
  // comes last, wherever it stands in the file.
  return sheets.sort(
    (a, b) => a.date.localeCompare(b.date) || compareVersions(a, b) || Number(objects(a)) - Number(objects(b))
  );
}

/** Why a sheet does not count, seen from today's table and owners. */
function refusal(sheet: Sheet, area: Area, role: string | undefined, needed: number) {
  if (!role) return `要由${area.roles.join('、')}签，名字和 owners.md 一致，一个人只能占一个角色`;
  if (sheet.doubts.length) return `${sheet.doubts.join('、')} 没有通过或有疑问`;
  if (!sheet.passed) return '结论是不通过';
  // Everything in the area is on the sheet, so a criterion added later is never covered by an older signature.
  const listed = [...sheet.looked, ...sheet.unseen];
  const absent = area.ids.filter(id => !listed.includes(id));
  if (absent.length) return `单子上没有 ${absent.join('、')}`;
  const foreign = listed.filter(id => !area.ids.includes(id));
  if (foreign.length) return `${foreign.join('、')} 不属于这个域`;
  if (sheet.looked.length < needed) return `只逐项看了 ${sheet.looked.length} 项，至少要看 ${needed} 项`;
}

export interface AreaState extends Area {
  /** The signatures that count, empty while the area is not signed. */
  signed: Sheet[];
  /** Why the area is not signed. */
  reasons: string[];
  /** The criteria a sheet objects to, with the day, until the area is signed again. */
  doubted: Map<string, string>;
}

/** D-33: whatever is signed again, the admission is signed again with it. So no other area may be ahead of it or object. */
function aheadOf(admitted: Sheet[], area: Area, sheets: Sheet[]) {
  const first = admitted.reduce((a, b) => (b.date < a.date ? b : a));
  const latest = new Map(sheets.filter(s => s.area !== area.name).map(s => [s.area, s]));
  return [...latest.values()].flatMap(s => {
    if (objects(s)) return [`「${s.area}」在 ${s.version} 的签字单没有通过`];
    if (s.date <= first.date && compareVersions(s, first) <= 0) return [];
    return [`「${s.area}」在 ${s.date} 为 ${s.version} 签过，${area.name}要跟着重签`];
  });
}

function judge(area: Area, sheets: Sheet[], people: Map<string, Set<string>>, untested: string[], errors: string[]) {
  const signed = new Map<string, Sheet>();
  const problems = new Map<string, string>();
  const doubted = new Map<string, string>();
  /** The last sheet of each signer for this version, as long as it says everything holds. */
  const passes = new Map<string, Sheet>();
  let version: string | undefined;
  let needed = area.needed;
  for (const sheet of sheets.filter(s => s.area === area.name)) {
    // A new version starts from nothing, so the four signers of one area always mean the same version.
    if (sheet.version !== version) {
      signed.clear();
      problems.clear();
      passes.clear();
      version = sheet.version;
    }
    if (objects(sheet)) passes.delete(sheet.signer);
    else passes.set(sheet.signer, sheet);
    if (objects(sheet)) for (const id of sheet.doubts.length ? sheet.doubts : area.ids) doubted.set(id, sheet.date);
    const roles = area.roles.filter(role => people.get(role)?.has(sheet.signer));
    const role = roles.length === 1 ? roles[0]! : undefined;
    const problem = refusal(sheet, area, role, needed);
    if (role && !problem) {
      signed.set(role, sheet);
      problems.delete(role);
      if (signed.size === area.roles.length) doubted.clear();
    } else {
      // Nobody knows whom a signer without the role speaks for, so the sheet cancels all before it.
      if (role) signed.delete(role);
      else signed.clear();
      problems.set(role ?? '', `${version} 里${sheet.signer}签的不算数，${problem}`);
    }
    // D-33: one criterion that does not hold ends the sampling, until the right person has looked at the whole area.
    if (objects(sheet)) needed = area.ids.length;
    else if (!problem && sheet.looked.length === area.ids.length) needed = area.needed;
  }
  // D-33: an area with an untested criterion cannot be signed. Such a sheet would start to count by itself once somebody
  // tests the criterion, and nobody would have looked at the result. So it has to go, it is not enough to ignore it.
  if (untested.length)
    for (const { version, signer } of passes.values())
      errors.push(
        `signoffs/${version}.md 「${area.name}」的 ${untested.join('、')} 还没测，${signer}签的通过作废。删掉这份签字单，测完重签`
      );
  const reasons: string[] = [];
  if (untested.length) reasons.push(`${untested.join('、')} 还没测`);
  const missing = area.roles.filter(role => !signed.has(role));
  if (!version) reasons.push('还没有签字单');
  else if (missing.length) reasons.push(...problems.values(), `还差${missing.join('、')}的签字`);
  else if (area.roles.length > 1) reasons.push(...aheadOf([...signed.values()], area, sheets));
  return { ...area, needed, signed: reasons.length ? [] : [...signed.values()], reasons, doubted };
}

/** The areas of the plan and whether each one is signed. Without story 206 there is nothing to sign by area. */
export function readSignoffs(
  documents: Map<string, string>,
  stories: Map<string, Story>,
  people: Map<string, Set<string>>,
  errors: string[],
  today: string
): AreaState[] {
  const areas = stories.has(admission) ? readAreas(documents.get(plan), errors) : [];
  // A story or a table that could not be read would only add false alarms here. The check fails anyway.
  if (!errors.length) compareAreas(areas, areas.length ? admissionIds(stories) : [], errors);
  const sheets = readSheets(documents, areas, errors, today);
  return areas.map(area => {
    const untested = area.ids.filter(id => criterion(stories, id)?.status === '⬜');
    return judge(area, sheets, people, untested, errors);
  });
}

function criterion(stories: Map<string, Story>, id: string) {
  const [story, number] = id.split('.');
  return stories.get(`MOMO-US-${story}`)?.criteria[Number(number) - 1];
}

/** Why nobody vouches for a criterion marked ✅, or undefined when somebody does. signed is the day of its own signature. */
export function signatureRefusal(areas: AreaState[], id: string, story: Story, signed?: string) {
  let day = signed;
  if (!day) {
    const area = areas.find(a => a.ids.includes(id));
    if (!area) return '它不在准入 206 的控制域里，只能逐项签';
    if (area.reasons.length) return `控制域「${area.name}」还没有签，${area.reasons.join('，')}`;
    const days = area.signed.map(s => s.date).sort();
    if (days[0]! < story.created || days.at(-1)! > story.updated)
      return `控制域「${area.name}」的签字日期早于这条故事的 created 或晚于 updated`;
    day = days[0]!;
  }
  // Whoever signed did not know of an objection that came later, or may not have known of one from the same day.
  const doubt = areas
    .flatMap(a => a.doubted.get(id) ?? [])
    .sort()
    .at(-1);
  if (doubt && doubt >= day) return `${doubt} 的签字单写着它没有通过或有疑问，要在那天以后重新签`;
}

/** The wide space of the form in the plan. */
const gap = '\u3000';
const sheetPath = 'requirements/signoffs/<版本>.md';

/** The form to fill in. It names no sample: the signer picks on the spot, so nobody can know before. */
export function blankSheet(area: Area) {
  return [
    ['版本：<tag>', `地区：${homeRegion}`, '模型：<生成> / <安全检查>'].join(gap),
    [`控制域：${area.name}`, '签字人：<姓名>', '日期：<YYYY-MM-DD>'].join(gap),
    '逐项看过：',
    ...(area.needed < area.ids.length ? [`没有单独看：${area.ids.join('、')}`] : []),
    '没有通过或有疑问的：',
    '结论：'
  ].join('\n');
}

function state(area: AreaState) {
  if (!area.signed.length) return `还没有签，${area.reasons.join('，')}`;
  const { version, models } = area.signed[0]!;
  return `已签，版本 ${version}，模型 ${models}，${area.signed.map(s => `${s.signer} ${s.date}`).join('、')}`;
}

const beforeSigning = '先选定模型、固定版本，再开始签。';

/** A sheet with a mistake in it was never read, so the state would say that there is none. Says what to correct instead. */
function mistakes(errors: string[]) {
  const wrong = errors.filter(error => error.startsWith('signoffs/'));
  if (wrong.length) return ['有签字单要先改好，才知道签没签上：', ...wrong.map(error => `- ${error}`)].join('\n');
}

export function listAreas(areas: AreaState[], errors: string[]) {
  const wrong = mistakes(errors);
  return [
    `共 ${areas.length} 个控制域，${areas.reduce((sum, area) => sum + area.ids.length, 0)} 项。看其中一个：pnpm audit:signoff <控制域>`,
    beforeSigning,
    ...(wrong ? [wrong] : []),
    ...areas.map(
      area =>
        `- ${area.name}（${area.roles.join('、')}，${area.ids.length} 项，${area.look}）${wrong ? '' : state(area)}`
    )
  ].join('\n');
}

/** All a signer needs for one area. */
export function describeArea(area: AreaState, stories: Story[], people: Map<string, Set<string>>, errors: string[]) {
  const byId = new Map(stories.map(story => [story.id, story]));
  const items = area.ids.map(id => ({ id, story: byId.get(`MOMO-US-${id.slice(0, 3)}`)!, ac: criterion(byId, id)! }));
  const pick = (test: (ac: (typeof items)[number]['ac']) => boolean) =>
    items.filter(item => test(item.ac)).map(item => item.id);
  const untested = pick(ac => ac.status === '⬜');
  const open = pick(ac => ac.status === '⚠️' && !ac.preReviewed);
  const sampled = area.needed < area.ids.length;
  const lines = [
    `# ${area.name}`,
    '',
    `谁签：${area.roles.map(role => `${role}（${[...(people.get(role) ?? [])].join('、') || 'owners.md 里还没有姓名'}）`).join('、')}${area.roles.length > 1 ? '，每人一份' : ''}`,
    `怎么看：${sampled ? `共 ${area.ids.length} 项，至少逐项看 ${area.needed} 项。看哪几项由签字人当场挑，不要先告诉开发的人` : `${area.ids.length} 项都要逐项看`}`,
    `现在：${mistakes(errors) ?? state(area)}`,
    `还没测，有一项就不能签：${untested.join('、') || '无'}`,
    ...(open.length ? [`测过，但证据没有写成工程预审，先看清还缺什么：${open.join('、')}`] : []),
    // Many a pre-review admits a gap in its last words, so an empty list above would be taken for permission.
    `${beforeSigning}每一项的证据都要读到最后，里面可能写着还缺什么，这条命令认不出来。${sampled ? '没有单独看的也一样，标 ✅ 以前要读。' : ''}`,
    ''
  ];
  for (const { id, story, ac } of items) {
    lines.push(
      `## ${id} ${ac.status} ${story.title}`,
      '',
      `前置条件：${ac.given}`,
      `操作：${ac.action}`,
      `预期结果：${ac.expected}`,
      `证据：${ac.evidence}`,
      ...ac.links.map(({ text, href }, i) => `[${i + 1}] ${text}：${repoPath(story.path, href)}`),
      `原文：requirements/${story.path}`,
      ''
    );
  }
  lines.push(
    '## 空白签字单',
    '',
    `把下面整块连同前后的 \`\`\` 放进 ${sheetPath}，填完再运行一次这条命令，看「现在」是不是「已签」。`,
    '版本是 tag，像 v0.9.0 这样。两个模型是这个版本在服务器上用的，像 qwen3:8b 这样。都向技术负责人要。',
    '「没有通过或有疑问的」写编号，没有就写「无」，原因写进那条故事。「结论」写「通过」或「不通过」。',
    ...(sampled
      ? ['单独看过的编号，从「没有单独看」移到「逐项看过」。全都看了就留空。']
      : [`这个域的编号：${area.ids.join('、')}`]),
    '发现一项站不住就写不通过，下一份要把整个域逐项看完。',
    '',
    '```text',
    blankSheet(area),
    '```'
  );
  return lines.join('\n');
}

function repoPath(story: string, link: string) {
  return /^[a-z][\w+.-]*:/iu.test(link) ? link : posix.join('requirements', posix.dirname(story), link);
}
