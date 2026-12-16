import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export function validTitle(title) {
  return /^(feat|fix|docs|refactor|perf|test|build|ci|chore|style|revert)(\([^)\r\n]+\))?!?: \S.+$/u.test(title.trim());
}

if (import.meta.main) {
  const input = process.argv[2];
  const message = input?.startsWith('--message=')
    ? input.slice('--message='.length)
    : input
      ? readFileSync(input, 'utf8')
      : execFileSync('git', ['log', '-1', '--format=%s'], { encoding: 'utf8' });
  if (!validTitle(message.split('\n')[0])) {
    console.error('请使用 type(scope): 说明，例如 docs(memory): 补充删除用例');
    process.exitCode = 1;
  }
}
