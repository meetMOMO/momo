import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readRequirements, renderViews } from './requirements-docs.ts';
import { blankSheet } from './requirements-signoffs.ts';
import { signoff } from './requirements.ts';

// Names, versions and areas are invented. 001 has nine criteria to sign, 002 two, and the admission 206 one.
const day = '2027-02-10';
const areas = `### 控制域和签字人

| 控制域 | 谁签 | 怎么看 | 项数 | 包含的验收项 |
| --- | --- | --- | --- | --- |
| 审核 | 安全 | 抽查 3 项 | 9 | [001](a.md) 1·2·3·4·5·6·7·8·9 |
| 删除 | 数据 | 逐项 | 2 | [002](b.md) 1·2 |
| 准入 | 四方 | 逐项 | 1 | [206](c.md) 1 |
`;
const owners = `## 角色

| 角色 | 谁 |
| --- | --- |
| 产品负责人 | 赵六 |
| 安全负责人 | 王小明 |
| 隐私负责人 | 上官婉儿 |
| 数据负责人 | 上官婉儿 |
| 技术负责人 | Jane Doe |
`;
const waiting = '| ⚠️ | 工程预审：[复验](../../x.md) |';
const passed = '| ✅ | [复验](../../x.md) |';

function story(number, count, { rows = {}, ...meta } = {}) {
  const id = `MOMO-US-${number}`;
  const data = {
    id,
    title: '试验',
    status: 'In Review',
    priority: 'High',
    epic: 'MOMO-EPIC-001',
    created: '2027-01-10',
    updated: day,
    tags: [],
    dependsOn: number === '206' ? ['MOMO-US-001', 'MOMO-US-002'] : [],
    signoff: Array.from({ length: count }, (_, i) => i + 1),
    ...meta
  };
  const table = Array.from(
    { length: count },
    (_, i) => `| ${i + 1} | 已登录 | 发送 | 可见 ${rows[i + 1] ?? rows.all ?? waiting}`
  );
  return [
    `stories/chat/${id}-test.md`,
    `---\n${JSON.stringify(data)}\n---\n## 验收标准

| # | 前置条件 | 操作 | 预期结果 | 状态 | 证据 |
| --- | --- | --- | --- | --- | --- |
${table.join('\n')}
`
  ];
}

const docs = (...changes) =>
  new Map([
    ['epics/MOMO-EPIC-001.md', '---\nid: MOMO-EPIC-001\ntitle: 文本\n---\n'],
    ['owners.md', owners],
    ['plans/2026-12-25-stage-0-decisions.md', areas],
    story('001', 9),
    story('002', 2),
    story('206', 1),
    ...changes
  ]);
const read = (...changes) => readRequirements(docs(...changes), day);
const errors = (...changes) => read(...changes).errors.join('\n');
const plan = (from, to) => ['plans/2026-12-25-stage-0-decisions.md', areas.replace(from, to)];

const review = {
  version: 'v0.9.0',
  area: '审核',
  signer: '王小明',
  date: '2027-02-01',
  looked: '001.1、001.4、001.7（3 项）',
  unseen: '001.2、001.3、001.5、001.6、001.8、001.9（6 项）'
};
const everything = '001.1、001.2、001.3、001.4、001.5、001.6、001.7、001.8、001.9';
const deletion = { ...review, area: '删除', signer: '上官婉儿', looked: '002.1、002.2', unseen: undefined };
const gate = { ...review, area: '准入', looked: '206.1', unseen: undefined };
const four = (change = {}) =>
  ['赵六', '王小明', '上官婉儿', 'Jane Doe'].map(signer => ({ ...gate, signer, ...change }));
function form(sheet) {
  const { region = '中国大陆', models = 'model-a / model-b', doubts = '无', result = '通过' } = sheet;
  return [
    [`版本：${sheet.version}`, `地区：${region}`, `模型：${models}`].join('\u3000'),
    [`控制域：${sheet.area}`, `签字人：${sheet.signer}`, `日期：${sheet.date}`].join('\u3000'),
    `逐项看过：${sheet.looked}`,
    ...(sheet.unseen === undefined ? [] : [`没有单独看：${sheet.unseen}`]),
    `没有通过或有疑问的：${doubts}`,
    `结论：${result}`
  ].join('\n');
}
const file = (version, ...sheets) => [
  `signoffs/${version}.md`,
  sheets.map(sheet => `\`\`\`text\n${typeof sheet === 'string' ? sheet : form(sheet)}\n\`\`\`\n`).join('\n')
];
const sheets = (...list) => file('v0.9.0', ...list);

// The ninth criterion of the sampled area was not looked at on its own, it is only on the sheet.
const marked = story('001', 9, { rows: { 9: passed } });
/** The same criterion, signed on its own. */
const own = text => story('001', 9, { rows: { 9: `| ✅ | [复验](../../x.md) · 签字：${text} |` } });
/** A sheet that does not count is no error by itself. It only keeps its area from being marked ✅. */
function refused(reason, ...files) {
  assert.equal(errors(...files), '', String(reason));
  const text = errors(marked, ...files);
  assert.match(text, /MOMO-US-001-test\.md AC#9 属安全或隐私验收，✅ 需要具名人员签字/, String(reason));
  assert.match(text, reason);
}

test('控制域签过以后，域里的验收项不用逐项签也能标 ✅，没有签字单时和以前一样不行', () => {
  assert.equal(errors(), '');
  refused(/控制域「审核」还没有签，还没有签字单/);
  assert.equal(errors(marked, sheets(review)), '');
  assert.equal(errors(story('001', 9, { rows: { all: passed }, status: 'Done' }), sheets(review)), '');
  // Looking at more than the sample, or at everything, is fine.
  assert.equal(errors(marked, sheets({ ...review, looked: everything, unseen: undefined })), '');
  assert.equal(errors(marked, sheets({ ...review, looked: everything, unseen: '无' })), '');
  assert.equal(errors(marked, sheets({ ...review, looked: everything, unseen: '' })), '');
  // One signed area says nothing about another.
  assert.match(errors(story('002', 2, { rows: { 1: passed } }), sheets(review)), /「删除」还没有签，还没有签字单/);
  assert.equal(errors(story('002', 2, { rows: { all: passed }, status: 'Done' }), sheets(review, deletion)), '');
});

test('逐项签仍然有效，证据里写错的签字不能靠签字单补上', () => {
  assert.equal(errors(own('王小明，2027-02-01')), '');
  // Product and technology sign nothing but the admission.
  assert.match(errors(own('赵六，2027-02-01')), /证据里的签字不对/);
  assert.match(errors(own('李四，2027-02-01'), sheets(review)), /AC#9 .*证据里的签字不对/);
  assert.match(
    errors(story('001', 9, { rows: { 9: waiting.replace('⚠️', '✅') } }), sheets(review)),
    /工程预审，不能标 ✅/
  );
  const views = renderViews(read(sheets(review), story('001', 9, { rows: { 8: passed, 9: passed } })));
  assert.match(views.get('capability-matrix.md'), /MOMO-US-001 AC#8\][^\n]*✅（按域签字）/);
  assert.match(
    renderViews(read(own('王小明，2027-02-01'))).get('capability-matrix.md'),
    /MOMO-US-001 AC#9\][^\n]*✅（已签字）/
  );
});

test('不在准入范围里的验收项没有控制域，只能逐项签', () => {
  const outside = story('009', 1, { rows: { all: passed } });
  assert.match(errors(outside, sheets(review)), /MOMO-US-009-test\.md AC#1 .*不在准入 206 的控制域里，只能逐项签/);
});

test('签字人不对、有疑问或不通过的签字单不算数', () => {
  refused(/李四签的不算数，要由安全负责人签/, sheets({ ...review, signer: '李四' }));
  refused(/上官婉儿签的不算数，要由安全负责人签/, sheets({ ...review, signer: '上官婉儿' }));
  refused(/王小明、李四签的不算数/, sheets({ ...review, signer: '王小明、李四' }));
  refused(/要由安全负责人签/, ['owners.md', owners.replace('王小明', '待填')], sheets(review));
  refused(/001\.4 没有通过或有疑问/, sheets({ ...review, doubts: '001.4' }));
  refused(/001\.4 没有通过或有疑问/, sheets({ ...review, doubts: '001.4', result: '不通过' }));
  refused(/结论是不通过/, sheets({ ...review, result: '不通过' }));
  // Today itself counts.
  assert.equal(errors(marked, sheets({ ...review, date: day })), '');
});

test('看得不够、漏列或多列的，都不算数', () => {
  refused(
    /只逐项看了 2 项，至少要看 3 项/,
    sheets({ ...review, looked: '001.1、001.4', unseen: '001.2、001.3、001.5、001.6、001.7、001.8、001.9' })
  );
  refused(/只逐项看了 0 项/, sheets({ ...review, looked: '无', unseen: everything }));
  // The rest has to be on the sheet too, so a criterion added later is not covered by an older signature.
  refused(/单子上没有 001\.9/, sheets({ ...review, unseen: '001.2、001.3、001.5、001.6、001.8' }));
  refused(/单子上没有 001\.2/, sheets({ ...review, unseen: undefined }));
  refused(/单子上没有 001\.2/, sheets({ ...review, unseen: '' }));
  refused(/002\.1 不属于这个域/, sheets({ ...review, unseen: '001.2、001.3、001.5、001.6、001.8、001.9、002.1' }));
  // An area that is looked at item by item takes no sample.
  const one = story('002', 2, { rows: { 1: passed } });
  assert.match(
    errors(one, sheets({ ...deletion, looked: '002.1', unseen: '002.2' })),
    /只逐项看了 1 项，至少要看 2 项/
  );
});

test('有一项还没测时，签的通过要删掉，不能留着等测完自己生效', () => {
  const untested = story('001', 9, { rows: { 2: '| ⬜ | — |' } });
  const gone = /^signoffs\/v0\.9\.0\.md 「审核」的 001\.2 还没测，王小明签的通过作废。删掉这份签字单，测完重签$/;
  // An error even though nothing is marked ✅ yet, so the sheet never gets to the day on which the criterion is tested.
  assert.match(errors(untested, sheets(review)), gone);
  assert.match(errors(story('001', 9, { rows: { 2: '| ⬜ | — |', 9: passed } }), sheets(review)), /001\.2 还没测/);
  // Nor does it wait for its signer to get the role, or for the other three of the admission.
  assert.match(errors(untested, sheets(review), ['owners.md', owners.replace('王小明', '待填')]), gone);
  const open = story('206', 1, { rows: { 1: '| ⬜ | — |' } });
  assert.match(errors(open, sheets(gate)), /「准入」的 206\.1 还没测，王小明签的通过作废/);
  // What says that the area does not hold may stay, and so may a pass that it replaced.
  const failed = { ...review, date: '2027-02-03', doubts: '001.2', result: '不通过' };
  assert.equal(errors(untested, sheets(failed)), '');
  assert.equal(errors(untested, sheets(review, failed)), '');
  for (const signer of ['王小明', '李四'])
    assert.equal(errors(untested, sheets(review), file('v0.10.0', { ...failed, version: 'v0.10.0', signer })), '');
  assert.match(errors(untested, sheets(failed, { ...review, date: '2027-02-04' })), gone);
});

test('签字单写着站不住的验收项，以前逐项签的和同一天签的通过都盖不过去', () => {
  const failed = { ...review, date: '2027-02-03', doubts: '001.9', result: '不通过' };
  const held = /AC#9 .*2027-02-03 的签字单写着它没有通过或有疑问，要在那天以后重新签/;
  assert.match(errors(own('王小明，2027-02-01'), sheets(failed)), held);
  assert.match(errors(own('王小明，2027-02-03'), sheets(failed)), held);
  assert.equal(errors(own('王小明，2027-02-04'), sheets(failed)), '');
  // The newest of several signatures counts.
  assert.equal(errors(own('王小明，2027-02-01，签字：上官婉儿，2027-02-04'), sheets(failed)), '');
  // A doubt about another criterion changes nothing, a 不通过 that names none is about all of them.
  assert.equal(errors(own('王小明，2027-02-01'), sheets({ ...failed, doubts: '001.4' })), '');
  assert.match(errors(own('王小明，2027-02-01'), sheets({ ...failed, doubts: '无' })), held);
  // It stays open in the next version, until somebody has signed the area after looking at all of it.
  const next = change => file('v0.10.0', { ...review, version: 'v0.10.0', date: '2027-02-05', ...change });
  assert.match(errors(own('王小明，2027-02-01'), sheets(failed), next({})), held);
  assert.equal(errors(own('王小明，2027-02-01'), sheets(failed), next({ looked: everything, unseen: undefined })), '');
  // Written on the sheet of another area it counts as well.
  const stray = { ...deletion, date: '2027-02-03', doubts: '001.9', result: '不通过' };
  assert.match(errors(marked, sheets(review, stray)), held);
  // On one day the objection wins, wherever it stands in the file.
  const same = { ...failed, date: review.date, doubts: '001.4' };
  refused(/001\.4 没有通过或有疑问/, sheets(review, same));
  refused(/001\.4 没有通过或有疑问/, sheets(same, { ...review, looked: everything, unseen: undefined }));
});

test('抽到一项站不住，下一份要把整个域看完，看完以后再恢复抽查', () => {
  const failed = { ...review, doubts: '001.4', result: '不通过' };
  const later = { ...review, date: '2027-02-03' };
  const full = { ...later, looked: everything, unseen: undefined };
  refused(/只逐项看了 3 项，至少要看 9 项/, sheets(failed, later));
  refused(/只逐项看了 3 项，至少要看 9 项/, sheets(failed), file('v0.10.0', { ...later, version: 'v0.10.0' }));
  // A second sample does not make up for it either.
  refused(/至少要看 9 项/, sheets(failed, { ...review, date: '2027-02-02' }, later));
  refused(/至少要看 9 项/, sheets(failed, { ...full, date: '2027-02-02', signer: '李四' }, later));
  assert.equal(errors(marked, sheets(failed, full)), '');
  assert.equal(errors(marked, sheets(failed, full, { ...review, date: '2027-02-04' })), '');
});

test('后签的代替先签的，不合格的新签字单让旧的也不算', () => {
  const next = change => file('v0.10.0', { ...review, version: 'v0.10.0', date: '2027-02-03', ...change });
  assert.equal(errors(marked, sheets(review), next({})), '');
  refused(/v0\.10\.0 里王小明签的不算数，结论是不通过/, sheets(review), next({ result: '不通过' }));
  refused(/v0\.10\.0 里李四签的不算数/, sheets(review), next({ signer: '李四' }));
  refused(/李四签的不算数/, sheets(review, { ...review, signer: '李四' }));
  // The day decides, not the number of the version.
  const again = { ...review, date: '2027-02-05', looked: everything, unseen: undefined };
  assert.equal(errors(marked, sheets(again), next({ result: '不通过' })), '');
  // On the same day the higher version is the later one, whatever order the files are read in.
  refused(/结论是不通过/, next({ date: review.date, result: '不通过' }), sheets(review));
});

test('准入要四个人各签一份，同一个版本，别的域为新版本签过它就要重签', () => {
  const open = story('206', 1, { rows: { 1: passed } });
  const check = (...files) => errors(open, ...files);
  assert.equal(check(sheets(...four())), '');
  assert.match(check(), /「准入」还没有签，还没有签字单/);
  for (const [i, role] of ['产品负责人', '安全负责人', '隐私负责人', '技术负责人'].entries()) {
    assert.match(check(sheets(...four().toSpliced(i, 1))), new RegExp(`「准入」还没有签，还差${role}的签字`));
  }
  assert.match(check(sheets(gate)), /还差产品负责人、隐私负责人、技术负责人的签字/);
  // Three of the old version and one of the new one do not add up.
  assert.match(
    check(sheets(...four().slice(0, 3)), file('v0.10.0', { ...four()[3], version: 'v0.10.0', date: '2027-02-02' })),
    /还差产品负责人、安全负责人、隐私负责人的签字/
  );
  assert.match(check(sheets(...four(), { ...gate, doubts: '206.1' })), /206\.1 没有通过或有疑问，还差安全负责人的签字/);
  assert.match(check(sheets(...four(), { ...gate, signer: '李四' })), /李四签的不算数/);
  // One person cannot speak for two of the four.
  const two = owners.replace('Jane Doe', '赵六、Jane Doe');
  assert.match(check(['owners.md', two], sheets(...four())), /赵六签的不算数.*一个人只能占一个角色/);
  const review2 = { ...review, version: 'v0.10.0', date: '2027-02-02' };
  const again = /「审核」在 2027-02-02 为 v0\.10\.0 签过，准入要跟着重签/;
  assert.match(check(sheets(...four()), file('v0.10.0', review2)), again);
  const gate2 = four({ version: 'v0.10.0', date: '2027-02-02' });
  assert.equal(check(sheets(...four()), file('v0.10.0', review2, ...gate2)), '');
  // Signed later, but still for the old version.
  const late = four({ date: '2027-02-03' });
  assert.match(check(sheets(...late), file('v0.10.0', review2)), again);
  // An area that the new version did not touch keeps its older signature.
  assert.equal(check(sheets(review), file('v0.10.0', ...gate2)), '');
  // Going back to the old version, the area is signed for it again.
  assert.equal(check(sheets(...late, { ...review, date: '2027-02-03' }), file('v0.10.0', review2)), '');
});

test('别的域在同一个版本里重签过或没有通过，准入也要重签', () => {
  const open = story('206', 1, { rows: { 1: passed } });
  const check = (...list) => errors(open, sheets(...list));
  assert.equal(check(review, ...four()), '');
  const again = /「审核」在 2027-02-02 为 v0\.9\.0 签过，准入要跟着重签/;
  assert.match(check(review, ...four(), { ...review, date: '2027-02-02' }), again);
  // All four have to come after it, not only the last of them.
  const late = four({ date: '2027-02-03' });
  assert.match(check({ ...review, date: '2027-02-02' }, ...four().slice(0, 2), ...late.slice(2)), again);
  assert.equal(check({ ...review, date: '2027-02-02' }, ...late), '');
  const failed = { ...review, doubts: '001.4', result: '不通过' };
  const held = /「准入」还没有签，「审核」在 v0\.9\.0 的签字单没有通过/;
  assert.match(check(...four(), { ...failed, date: '2027-02-02' }), held);
  assert.match(check(failed, ...four()), held);
  assert.match(check(failed, ...four({ date: '2027-02-02' })), held);
  const full = { ...review, date: '2027-02-02', looked: everything, unseen: undefined };
  assert.match(check(failed, full, ...four()), again);
  assert.equal(check(failed, full, ...four({ date: '2027-02-02' })), '');
});

test('签字日期要在故事的 created 和 updated 之间，和逐项签一样', () => {
  const row = { rows: { 9: passed } };
  assert.match(errors(story('001', 9, { ...row, updated: '2027-01-31' }), sheets(review)), /晚于 updated/);
  assert.match(errors(story('001', 9, { ...row, created: '2027-02-02' }), sheets(review)), /早于这条故事的 created/);
});

test('写错的签字单直接不通过，不管有没有标 ✅', () => {
  const bad = (sheet, reason) => assert.match(errors(sheets(sheet)), reason);
  bad(blankSheet({ name: '审核', needed: 3, ids: ['001.1', '001.2', '001.3', '001.4'] }), /第 1 份：「版本」还没有填/);
  bad({ ...review, version: 'v0.9.1' }, /版本是 v0\.9\.1，文件应叫 signoffs\/v0\.9\.1\.md/);
  // A version that has no order, such as the commit that the server shows, cannot be told from a newer one.
  for (const version of ['latest', '-', '待定', '0123456789ab', 'v0.9', 'v0.9.0-draft'])
    bad({ ...review, version }, /「版本」应写这个版本的 tag/);
  bad({ ...review, region: '<地区>' }, /「地区」还没有填/);
  for (const region of ['中国大陆 备注', '日本', '待定', '-'])
    bad({ ...review, region }, /「地区」只能写中国大陆，见 D-31/);
  bad({ ...review, models: '<生成> / <安全检查>' }, /「模型」还没有填/);
  for (const models of [
    'model-a',
    'Model A / model-b',
    'model-a/model-b',
    '待定 / 待定',
    'model-a / 无',
    '- / -',
    '… / …'
  ])
    bad({ ...review, models }, /「模型」应写成.*名字里没有空格.*还没选定就先不要签/);
  for (const models of ['TBD / TBD', 'model-a / none', 'n/a / model-b'])
    bad({ ...review, models }, /「模型」还没有选定/);
  assert.equal(errors(marked, sheets({ ...review, models: 'maker/Model-3.5_plus / model3:8b' })), '');
  bad({ ...review, area: '没有的域' }, /没有叫「没有的域」的控制域/);
  bad({ ...review, signer: '<姓名>' }, /「签字人」还没有填/);
  bad({ ...review, date: '2027-02-30' }, /没有 2027-02-30 这一天/);
  bad({ ...review, date: '2027/02/01' }, /「日期」应写成/);
  // Waiting for the day would make it count without anyone touching it.
  bad({ ...review, date: '2027-02-11' }, /2027-02-11 还没到，应写签字当天/);
  bad({ ...review, looked: '' }, /「逐项看过」还没有填/);
  bad({ ...review, looked: '001.1、001.4、001.7（4 项）' }, /写着 4 项，实际列了 3 项/);
  bad({ ...review, looked: '001.1、001.4、001.7、001.2' }, /001\.2 写了两次/);
  bad({ ...review, looked: '第一项' }, /「第一项」不是验收项编号/);
  bad({ ...review, doubts: '' }, /「没有通过或有疑问的」还没有填/);
  bad({ ...review, doubts: '某人说没问题' }, /不是验收项编号/);
  bad({ ...review, result: '基本通过' }, /只能写「通过」或「不通过」/);
  bad(`${form(review)}\n备注：口头同意`, /只能写「通过」或「不通过」/);
  bad(form(review).replace(/^结论.*$/m, ''), /「结论」还没有填/);
  bad(`说明\n${form(review)}`, /开头应是「版本：」/);
  bad(`${form(review)}\n结论：通过`, /「结论」写了两次/);
  assert.match(errors(sheets(review, { ...deletion, models: 'model-c / model-b' })), /第 2 份：模型和前面的不一样/);
  assert.match(errors(['signoffs/v0.9.0.md', form(review)]), /只放标题和代码块/);
  assert.match(errors([...sheets(review)].with(1, `口头同意\n\n${sheets(review)[1]}`)), /只放标题和代码块/);
  assert.match(errors(['signoffs/old/v0.9.0.md', sheets(review)[1]]), /文件应叫 signoffs\/v0\.9\.0\.md/);
});

test('半角标点、普通空格和换行写的签字单一样能认', () => {
  const text = form(review).normalize('NFKC').replaceAll('、', ', ').replaceAll(' 签字人', '\n签字人');
  assert.match(text, /^控制域:审核$/m);
  assert.equal(errors(marked, sheets(text)), '');
});

test('验收项漏归、重复归或已经不存在时点名，表格写错也不通过', () => {
  assert.match(
    errors(plan('9 | [001](a.md) 1·2·3·4·5·6·7·8·9', '8 | [001](a.md) 1·2·3·4·5·6·7·8')),
    /验收项 001\.9 没有归进任何控制域/
  );
  assert.match(errors(story('002', 3)), /验收项 002\.3 没有归进任何控制域/);
  assert.match(
    errors(plan('2 | [002](b.md) 1·2', '3 | [002](b.md) 1·2、[001](a.md) 9')),
    /001\.9 归了两次，在「审核」和「删除」/
  );
  assert.match(errors(plan('2 | [002](b.md) 1·2', '3 | [002](b.md) 1·2·7')), /「删除」里的 002\.7 不在准入 206/);
  assert.match(
    errors(story('002', 2, { rows: { 2: '| ⬜ | — |' }, signoff: [1] })),
    /「删除」里的 002\.2 不在准入 206/
  );
  assert.match(
    errors(story('009', 1), plan('2 | [002](b.md) 1·2', '3 | [002](b.md) 1·2、[009](b.md) 1')),
    /009\.1 不在准入/
  );
  // The size of the sample follows from the decision, the table cannot make it smaller.
  assert.match(errors(plan('抽查 3 项', '抽查 2 项')), /「审核」有 9 项，「怎么看」应写「抽查 3 项」或「逐项」/);
  assert.match(errors(plan('抽查 3 项', '全看')), /应写「抽查 3 项」/);
  assert.equal(errors(plan('抽查 3 项', '逐项')), '');
  assert.match(errors(plan('| 9 |', '| 10 |')), /项数写的是 10，实际列了 9 项/);
  assert.match(errors(plan('| 安全 |', '| 技术 |')), /「谁签」应是/);
  assert.match(errors(plan('| 删除 |', '| 审核 |')), /「审核」没有名字或写了两次/);
  assert.match(errors(plan('1·2 |', '1，2 |')), /应写成「001 1·4」这样/);
  assert.match(errors(plan('怎么看', '看法')), /缺少表头为/);
  const lost = docs();
  lost.delete('plans/2026-12-25-stage-0-decisions.md');
  assert.match(readRequirements(lost, day).errors.join(), /缺少表头为/);
});

test('取签字单的命令写出验收项、证据和没测的，不替签字人挑，照着填就能签', t => {
  const root = mkdtempSync(join(tmpdir(), 'momo-signoff-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const save = entries => {
    for (const [path, text] of entries) {
      mkdirSync(dirname(join(root, 'requirements', path)), { recursive: true });
      writeFileSync(join(root, 'requirements', path), text);
    }
  };
  save(docs(story('002', 2, { rows: { 2: '| ⬜ | — |' } })));
  const list = signoff(root);
  assert.deepEqual(list.errors, []);
  assert.match(list.text, /共 3 个控制域，12 项/);
  assert.match(list.text, /- 审核（安全负责人，9 项，抽查 3 项）还没有签，还没有签字单/);
  assert.deepEqual(signoff(root, '没有的域').errors, ['没有叫「没有的域」的控制域']);

  const { text } = signoff(root, '审核');
  assert.match(text, /谁签：安全负责人（王小明）/);
  assert.match(text, /共 9 项，至少逐项看 3 项。看哪几项由签字人当场挑/);
  assert.match(
    text,
    /## 001\.9 ⚠️ 试验\n\n前置条件：已登录\n操作：发送\n预期结果：可见\n证据：工程预审：复验\[1\]\n\[1\] 复验：requirements\/x\.md\n/
  );
  // Nothing may read like permission to sign, a pre-review can still say what is missing.
  assert.match(text, /先选定模型、固定版本，再开始签。每一项的证据都要读到最后.*没有单独看的也一样/);
  assert.doesNotMatch(text, /先看清还缺什么/);
  assert.match(list.text, /先选定模型、固定版本，再开始签/);
  assert.match(text, /\n逐项看过：\n/);
  assert.match(text, new RegExp(`\\n没有单独看：${everything}\\n`));
  assert.match(signoff(root, '删除').text, /还没测，有一项就不能签：002\.2/);
  assert.doesNotMatch(signoff(root, '删除').text, /没有单独看/);

  // Filled in as the text says, with today's date.
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
  const filled = /```text\n[\s\S]*```$/
    .exec(text)[0]
    .replace('<tag>', 'v0.9.0')
    .replace('<生成>', 'model-a')
    .replace('<安全检查>', 'model-b')
    .replace('<姓名>', '王小明')
    .replace('<YYYY-MM-DD>', today)
    .replace('逐项看过：', '逐项看过：001.2、001.3、001.9')
    .replace(/没有单独看：.*/, '没有单独看：001.1、001.4、001.5、001.6、001.7、001.8')
    .replace('有疑问的：', '有疑问的：无')
    .replace('结论：', '结论：通过');
  save([['signoffs/v0.9.0.md', `${filled}\n`]]);
  assert.match(signoff(root, '审核').text, /现在：已签，版本 v0\.9\.0，模型 model-a \/ model-b，王小明 /);

  // A mistake is named where the signer looks for the state, which would otherwise say that there is no sheet.
  save([['signoffs/v0.9.0.md', `${filled.replace('model-a', 'Model A')}\n`]]);
  for (const name of ['审核', undefined]) {
    const wrong = signoff(root, name);
    assert.match(wrong.text, /有签字单要先改好，才知道签没签上：\n- signoffs\/v0\.9\.0\.md 第 1 份：「模型」应写成/);
    assert.doesNotMatch(wrong.text, /还没有签字单/);
    assert.equal(wrong.errors.length, 1);
  }

  // After a failed sheet the next one asks for the whole area.
  save([['signoffs/v0.9.0.md', `${filled.replace('结论：通过', '结论：不通过')}\n`]]);
  assert.match(signoff(root, '审核').text, /怎么看：9 项都要逐项看/);
});

test('控制域的名字打成两个词时说没有这个域，不报程序错误', () => {
  const script = fileURLToPath(new URL('requirements.ts', import.meta.url));
  const run = spawnSync(process.execPath, [script, '--signoff', '删除', '与恢复'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /- 删除与恢复（/);
  assert.equal(run.stderr.trim(), '没有叫「删除 与恢复」的控制域');
});
