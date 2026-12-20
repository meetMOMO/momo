const byId = id => document.getElementById(id);
const intent = {
  share: '日常分享',
  vent: '倾诉',
  advice: '寻求建议',
  recall: '询问记忆',
  plan: '安排或推荐',
  correct: '更正或撤回',
  task: '独立任务',
  other: '其他'
};
const relation = {
  father: '父亲',
  mother: '母亲',
  partner: '伴侣',
  child: '子女',
  sibling: '兄弟姐妹',
  grandparent: '祖辈',
  relative: '亲属',
  friend: '朋友',
  ex: '前任',
  colleague: '同事',
  manager: '上级',
  report: '下属',
  classmate: '同学',
  teacher: '老师',
  roommate: '室友',
  neighbor: '邻居',
  pet: '宠物'
};
const trait = { routine: '日常作息', living: '生活方式', diet: '饮食', work_style: '工作学习方式' };
const action = { new: '新增', alias: '补充别名', end: '关系结束' };
const titles = {
  intent: '这一轮想要什么？',
  extraction: '提到了哪些人物和画像？',
  sequence: '哪些画像已满足候选条件？'
};
const hints = {
  intent: '按说话人的主要意图选一项。',
  extraction:
    '只标与本人直接相关的新关系、已有关系的变化和本人的稳定特征。重复提及已知人物不新增，同名不同人分开标。姓名未知时留空，别名和关系结束填原名。排除一次性状态、转述、台词、玩笑、假设和敏感信息。',
  sequence:
    '只看本人习惯。明确的长期习惯可直接标注。其他情况需在两个不同会话中提到同一习惯，间隔至少 24 小时。排除他人特征、转述、台词、假设、玩笑和敏感信息。'
};
let data,
  index,
  editing = false,
  unsaved = false;
const defaultCardUrl = '/review/cards/v05-a.json';
const hosted = ['http:', 'https:'].includes(location.protocol);
const loadCard = async url => {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw Error();
  return response.json();
};
const defaultCard = hosted ? loadCard(defaultCardUrl).catch(() => null) : Promise.resolve(null);
const progressKey = packet => `momo.review.v05.${packet.batch}.${packet.reviewer}`;
const node = (tag, text = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
const message = text => (byId('message').textContent = text);
const validPerson = p =>
  p &&
  Object.hasOwn(action, p.action) &&
  Object.hasOwn(relation, p.relation) &&
  (p.name === null || typeof p.name === 'string');
const validTraits = items => Array.isArray(items) && items.every(t => Object.hasOwn(trait, t));
function valid(q, answer) {
  if (answer === null) return true;
  if (q.task === 'intent') return typeof answer === 'string' && Object.hasOwn(intent, answer);
  if (q.task === 'sequence') return validTraits(answer);
  return Array.isArray(answer?.people) && answer.people.every(validPerson) && validTraits(answer.traits);
}
function answerFor(q) {
  const answer = data.aiAnswers && Object.hasOwn(data.aiAnswers, q.id) ? data.aiAnswers[q.id] : q.aiAnswer;
  return valid(q, answer) ? answer : undefined;
}
async function withBundledAnswers(packet) {
  if (!hosted || packet?.aiAnswers || !Array.isArray(packet?.questions) || packet.questions.some(q => 'aiAnswer' in q))
    return packet;
  let bundled = await defaultCard;
  if (bundled?.batch !== packet.batch) bundled = await loadCard('/review/cards/legacy-a.json').catch(() => null);
  if (bundled?.batch !== packet.batch || !bundled.aiAnswers) return packet;
  return {
    ...packet,
    aiModel: bundled.aiModel,
    aiAnswers: Object.fromEntries(
      packet.questions.filter(q => Object.hasOwn(bundled.aiAnswers, q.id)).map(q => [q.id, bundled.aiAnswers[q.id]])
    )
  };
}
function personText(person) {
  return [action[person.action], relation[person.relation], person.name].filter(Boolean).join(' · ');
}
function formatAnswer(q, answer, empty = '暂无答案') {
  if (answer === null || answer === undefined) return empty;
  if (q.task === 'intent') return intent[answer] ?? String(answer);
  const people = q.task === 'sequence' ? [] : (answer.people ?? []).map(personText);
  const traits = (q.task === 'sequence' ? answer : (answer.traits ?? [])).map(value => trait[value] ?? String(value));
  const lines = [...people, ...traits];
  return lines.length ? lines.join('\n') : '没有候选';
}
function readDraftAnswer(q) {
  if (q.task === 'intent') return byId('form').elements.choice?.value || null;
  const people = [],
    traits = [];
  for (const row of byId('rows').children) {
    const [first, second, name] = row.children;
    if (row.dataset.type === 'person') {
      if (!first.value || !second.value) return null;
      people.push({ action: first.value, relation: second.value, name: name.value.trim() || null });
    } else if (first.value) traits.push(first.value);
  }
  if (!people.length && !traits.length) return byId('none').checked ? [] : null;
  return q.task === 'sequence' ? traits : { people, traits };
}
function renderExpected(q, answer = data.answers[q.id]) {
  byId('expected-answer').textContent = formatAnswer(q, answer, answer === null ? '待填写' : '没有候选');
}
function select(name, choices, value) {
  const el = node('select');
  el.required = true;
  el.setAttribute('aria-label', name);
  el.add(new Option(name, ''));
  for (const [code, label] of Object.entries(choices)) el.add(new Option(label, code));
  el.value = value ?? '';
  return el;
}
function syncNone() {
  byId('none').disabled = !!byId('rows').childElementCount;
  if (byId('none').disabled) byId('none').checked = false;
}
function addRow(type, item) {
  const row = node('div');
  row.className = 'row';
  row.dataset.type = type;
  if (type === 'person') {
    const name = node('input');
    name.placeholder = '原名或姓名，可留空';
    name.setAttribute('aria-label', '人物姓名');
    name.value = item?.name ?? '';
    row.append(select('操作', action, item?.action), select('关系', relation, item?.relation), name);
  } else row.append(select('画像类别', trait, item));
  const remove = node('button', '移除');
  remove.type = 'button';
  remove.onclick = () => {
    row.remove();
    syncNone();
    editing = true;
    if (data && index >= 0) renderExpected(data.questions[index], readDraftAnswer(data.questions[index]));
  };
  row.append(remove);
  byId('rows').append(row);
  syncNone();
}
function show(at) {
  const q = data.questions[at],
    answer = data.answers[q.id];
  const total = data.questions.length,
    count = Object.values(data.answers).filter(x => x !== null).length;
  index = at;
  editing = false;
  message('');
  byId('number').value = at + 1;
  byId('number').max = total;
  byId('progress').max = total;
  byId('progress').value = count;
  byId('status').textContent = '评审 ' + data.reviewer + ' · 已确认 ' + count + ' / ' + total + ' · 本机已保存';
  byId('meta').textContent = '第 ' + (at + 1) + ' 题 · ' + (answer === null ? '待填写' : '已确认') + ' · ' + q.id;
  byId('title').textContent = titles[q.task];
  byId('prev').disabled = at === 0;
  byId('next').disabled = at === total - 1;
  byId('blank').disabled = count === total;
  byId('download').textContent = count === total ? '下载完整回件' : '导出进度';
  byId('known').textContent = (q.known ?? [])
    .map(
      p =>
        '已知人物 · ' + [...new Set([p.name, relation[p.relation], ...(p.aliases ?? [])].filter(Boolean))].join(' / ')
    )
    .join('；');
  const text = byId('text');
  text.replaceChildren();
  if (q.task === 'sequence') {
    for (const m of q.messages)
      text.append(node('small', '会话 ' + m.conversation + ' · 第 ' + m.hours + ' 小时'), node('blockquote', m.input));
  } else text.append(node('blockquote', q.input));
  byId('hint').textContent = hints[q.task];
  const aiAnswer = answerFor(q);
  byId('ai-answer').textContent = formatAnswer(q, aiAnswer);
  const aiModel = data.aiModel ?? q.aiModel;
  byId('ai-source').textContent =
    aiAnswer === null || aiAnswer === undefined
      ? '这道题卡未附带模型预测'
      : aiModel
        ? '题卡随附的当前结果 · ' + aiModel
        : '题卡随附的当前模型结果';
  renderExpected(q, answer);
  byId('options').replaceChildren();
  byId('rows').replaceChildren();
  byId('add').hidden = q.task === 'intent';
  byId('person').hidden = q.task !== 'extraction';
  byId('none').checked = false;
  if (q.task === 'intent') {
    for (const [value, label] of Object.entries(intent)) {
      const radio = node('input');
      radio.type = 'radio';
      radio.name = 'choice';
      radio.value = value;
      radio.checked = answer === value;
      radio.required = true;
      const field = node('label'),
        caption = node('span', label);
      caption.append(node('small', value));
      field.append(radio, caption);
      byId('options').append(field);
    }
  } else if (answer !== null) {
    for (const p of answer.people ?? []) addRow('person', p);
    for (const t of answer.traits ?? answer) addRow('trait', t);
    byId('none').checked = !byId('rows').childElementCount;
  }
  syncNone();
  byId('save').textContent = count === total ? '确认修改' : '确认并继续';
  byId('title').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function go(at) {
  if (!editing || confirm('本题还有未确认的修改，放弃这些修改并离开本题？')) show(at);
}
function nextBlank() {
  for (let n = 1; n <= data.questions.length; n++) {
    const at = (index + n) % data.questions.length;
    if (data.answers[data.questions[at].id] === null) return at;
  }
  return -1;
}
function readLocalProgress(packet) {
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey(packet)) ?? 'null');
    if (
      !saved ||
      saved.batch !== packet.batch ||
      saved.reviewer !== packet.reviewer ||
      !saved.answers ||
      Object.keys(saved.answers).length !== packet.questions.length ||
      !packet.questions.every(question => Object.hasOwn(saved.answers, question.id))
    )
      return null;
    return saved;
  } catch {
    return null;
  }
}
function persistProgress() {
  if (!data) return;
  try {
    localStorage.setItem(
      progressKey(data),
      JSON.stringify({ version: 1, batch: data.batch, reviewer: data.reviewer, index, answers: data.answers })
    );
  } catch {
    message('本机存储不可用，请定期导出进度。');
  }
}
function openPacket(packet, restore = false) {
  const saved = restore ? readLocalProgress(packet) : null;
  const candidate = {
    ...packet,
    answers: { ...packet.answers, ...(saved?.answers ?? {}) }
  };
  const { reviewer, batch, questions, answers } = candidate;
  if (
    !['A', 'B', 'C'].includes(reviewer) ||
    !/^[a-f0-9]{64}$/.test(batch) ||
    !Array.isArray(questions) ||
    !questions.length ||
    new Set(questions.map(q => q.id)).size !== questions.length ||
    !answers ||
    Object.keys(answers).length !== questions.length ||
    !questions.every(
      q =>
        /^[a-f0-9]{16}$/.test(q.id) &&
        Object.hasOwn(titles, q.task) &&
        (q.task === 'sequence'
          ? Array.isArray(q.messages) && q.messages.every(m => typeof m.input === 'string')
          : typeof q.input === 'string') &&
        valid(q, answers[q.id])
    )
  )
    throw Error();
  data = candidate;
  index = -1;
  const first = nextBlank();
  const savedIndex = Number.isInteger(saved?.index) ? Math.max(0, Math.min(saved.index, questions.length - 1)) : null;
  show(savedIndex ?? (first < 0 ? 0 : first));
  persistProgress();
  byId('intro').hidden = true;
  byId('workspace').hidden = byId('download').hidden = false;
}
byId('open').onclick = () => {
  if (!editing || confirm('本题还有未确认的修改，放弃这些修改并打开其他题卡？')) byId('file').click();
};
byId('file').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    openPacket(await withBundledAnswers(JSON.parse(await file.text())));
  } catch {
    message('无法打开。请选择有效的新题 A、B、C 题卡或进度文件。');
  }
  event.target.value = '';
};
defaultCard
  .then(packet => {
    if (!data && packet) openPacket(packet, true);
    else if (!data && hosted) throw Error();
  })
  .catch(() => {
    if (!data) message('新题加载失败，请导入有效的新题 A、B、C 题卡或进度文件。');
  });
for (const type of ['person', 'trait'])
  byId(type).onclick = () => {
    addRow(type);
    message('');
    editing = true;
    byId('rows').lastChild.firstChild.focus();
  };
byId('form').oninput = () => {
  editing = true;
  message('');
  renderExpected(data.questions[index], readDraftAnswer(data.questions[index]));
};
byId('form').onsubmit = event => {
  event.preventDefault();
  const q = data.questions[index];
  let answer;
  if (q.task === 'intent') answer = byId('form').elements.choice.value;
  else {
    const people = [],
      traits = [];
    for (const row of byId('rows').children) {
      const [first, relation, name] = row.children;
      if (row.dataset.type === 'person')
        people.push({ action: first.value, relation: relation.value, name: name.value.trim() || null });
      else traits.push(first.value);
    }
    if (!people.length && !traits.length && !byId('none').checked) return message('请添加候选或明确勾选「没有候选」。');
    answer = q.task === 'sequence' ? traits : { people, traits };
  }
  data.answers[q.id] = answer;
  unsaved = true;
  const at = nextBlank();
  show(at < 0 ? index : at);
  persistProgress();
  if (at < 0) message('已全部确认，请下载完整回件。');
};
byId('prev').onclick = () => go(index - 1);
byId('next').onclick = () => go(index + 1);
byId('jump').onclick = () => {
  const n = byId('number').valueAsNumber;
  if (Number.isInteger(n) && n >= 1 && n <= data.questions.length) go(n - 1);
  else message('请输入范围内的题号。');
};
byId('blank').onclick = () => go(nextBlank());
byId('download').onclick = () => {
  if (editing) return message('请先确认当前修改，再导出。');
  const complete = nextBlank() === -1;
  const link = node('a');
  link.download = data.reviewer + (complete ? '' : '.progress') + '.json';
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  unsaved = false;
  message(complete ? '请将下载的完整 JSON 文件交回组织者。' : '请保留进度文件，下次打开它即可继续。');
};
window.onbeforeunload = event => {
  if (editing || unsaved) {
    event.preventDefault();
    event.returnValue = true;
  }
};
