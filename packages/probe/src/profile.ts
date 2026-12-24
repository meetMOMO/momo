import { writeSync } from 'node:fs';

// MOMO_PROFILE=server is the one way to run Momo for real accounts (MOMO-US-401). The API and the worker both start
// here, so neither can come up on a server with a developer switch still on. MOMO_UNDERSTAND_TRIAL is not one of them: while
// a server is debugged with invented accounts, it may try models that have not passed MOMO-US-209 (D-20).
const off = new Set(['', 'off', 'false']);
const development = [
  'MOMO_SYNTHETIC',
  'MOMO_EVALUATION',
  'MOMO_GREETING',
  'MOMO_SPEECH',
  'MOMO_LOCAL_INPUT',
  'MOMO_LOCAL_SPEECH',
  'MOMO_LOCAL_SPEAKER_MODEL'
];

export class StartupError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`服务没有启动，请先改好这些设置：\n${problems.map(problem => `- ${problem}`).join('\n')}`);
  }
}

// What stops this process from starting, one line each. A line names variables and never quotes a value.
export function checkProfile(env: NodeJS.ProcessEnv): { server: boolean; problems: string[] } {
  const profile = env.MOMO_PROFILE?.trim() ?? '';
  if (!profile) return { server: false, problems: [] };
  if (profile !== 'server') return { server: false, problems: ['MOMO_PROFILE 只能填 server，或者留空'] };
  const on = (name: string) => !off.has(env[name]?.trim() ?? '');
  const conflicts = [...development, ...Object.keys(env).filter(name => name.startsWith('MOMO_ADMISSION_'))].filter(on);
  return {
    server: true,
    problems: [
      ...(env.DATABASE_URL?.trim() ? [] : ['缺 DATABASE_URL（数据库连接）']),
      // Always the developer switch. Without the profile, the same settings would open the fixture accounts.
      ...conflicts.map(name => `${name} 和 MOMO_PROFILE=server 冲突。请去掉 ${name}，它只用于开发和测试`)
    ]
  };
}

// For entry points. A setting to fix is printed as is, without a stack trace, and the process ends.
export function orExit<T>(load: () => T): T {
  try {
    return load();
  } catch (error) {
    if (!(error instanceof StartupError)) throw error;
    writeSync(2, error.message + '\n');
    process.exit(1);
  }
}
