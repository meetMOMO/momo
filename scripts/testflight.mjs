import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Says when the iPhone build that testers have stops opening (MOMO-US-614 AC 7): node scripts/testflight.mjs
// With --remind it also opens an issue in this repository, which .github/workflows/testflight.yml does every day.
// Apple is never asked: the upload date is what a person wrote into apps/mobile/testflight.json.
const lifetime = 90;
// Days left at which a reminder is due. Each is opened once: closing one means it was seen, and the next still comes.
const stages = [14, 5, 0];

const dayOf = date => Date.parse(date) / 86_400_000;
const dateOf = day => new Date(day * 86_400_000).toISOString().slice(0, 10);

export function expiry(live, today) {
  if (live === null) return;
  const { version, build, uploaded } = live ?? {};
  const wrong = [];
  if (!/^\d+\.\d+\.\d+$/.test(version)) wrong.push('version 要写成 0.1.0 这样');
  if (!Number.isSafeInteger(build) || build < 1) wrong.push('build 要填从 1 开始的整数');
  const start = /^\d{4}-\d{2}-\d{2}$/.test(uploaded) ? dayOf(uploaded) : NaN;
  // A day that does not exist, such as 02-30, may be read as one in the next month.
  if (Number.isNaN(start) || dateOf(start) !== uploaded) wrong.push('uploaded 要写成 2027-01-10 这样的日期');
  // A mistyped year would keep the reminder away for months.
  else if (start > dayOf(today)) wrong.push('uploaded 是上传那天，不能晚于今天');
  if (wrong.length) throw new Error(`apps/mobile/testflight.json：${wrong.join('；')}`);
  const end = start + lifetime;
  return { name: `iPhone 测试版 ${version}（${build}）`, uploaded, ends: dateOf(end), left: end - dayOf(today) };
}

export function describe(live, today) {
  const found = expiry(live, today);
  if (!found) return '还没有发过 iPhone 测试版，不用提醒';
  const { name, uploaded, ends, left } = found;
  return `${name}在 ${uploaded} 上传，${left > 0 ? `${ends} 失效，还有 ${left} 天` : `${ends} 到期，已经装上的也打不开`}`;
}

// `gh` runs the GitHub command line. Returns the title of the reminder it opened, if one was due and new.
export function remind(live, today, gh) {
  const found = expiry(live, today);
  const stage = found && stages.findLast(days => found.left <= days);
  if (stage === undefined) return;
  const title = `${found.name}${stage ? `${stage} 天内失效` : '到期了'}`;
  // Not --search: its index lags behind, and a missed match would open the same reminder every day.
  const opened = JSON.parse(gh('issue', 'list', '--state', 'all', '--limit', '500', '--json', 'title'));
  if (opened.some(issue => issue.title === title)) return;
  const body = `${describe(live, today)}。

1. 按 \`docs/mobile-app.md\` 发新版。发给团队以外的人可能要等苹果审核，要留出时间。
2. 对方能装上新版以后，更新 \`apps/mobile/testflight.json\`，合进 main。不更新会继续提醒旧版。

不再发 iPhone 测试版时，把 \`live\` 改成 \`null\`。日期来自仓库里的记录，没有向苹果核对过。`;
  gh('issue', 'create', '--title', title, '--body', body);
  return title;
}

if (import.meta.main) {
  const flags = process.argv.slice(2);
  if (flags.some(flag => flag !== '--remind')) {
    console.error('用法：node scripts/testflight.mjs [--remind]');
    process.exit(2);
  }
  const { live } = JSON.parse(readFileSync(new URL('../apps/mobile/testflight.json', import.meta.url), 'utf8'));
  // The day in Shanghai, as the operator writes it.
  const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
  try {
    console.log(describe(live, today));
    const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    const opened = flags.length ? remind(live, today, gh) : undefined;
    if (opened) console.log(`已在 GitHub 上提醒：${opened}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
