import { readFileSync } from 'node:fs';

const { packageManager, engines } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const pnpm = /^pnpm\/(\d+)\./.exec(process.env.npm_config_user_agent ?? '');
if (!pnpm || Number(pnpm[1]) < 12 || Number(process.versions.node.split('.')[0]) < 26) {
  console.error(`请使用 Node.js ${engines.node} 和 ${packageManager} 执行 pnpm install。`);
  process.exitCode = 1;
}
