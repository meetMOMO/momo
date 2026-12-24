import { execFile } from 'node:child_process';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { bailianSpeech, minimaxSpeech } from '@meetmomo/momo-llm';
import { orExit } from '@meetmomo/momo-probe/profile';
import { loadConfig } from '../config.js';
import { noticeShelf, noticeTexts, type NoticeText } from './notices.js';

// Makes the recordings a device needs (MOMO-US-623). Run it again after the words or the number changed: it only adds
// what is missing.
//   --list    names what is missing and prints the words, for anyone who records them by other means
//   --speech  has the configured reading service speak them, which it bills like any reply
//   --say     uses the voice of this Mac, for development
const usage = 'node apps/api/dist/voice/record.js --list | --speech | --say';

export async function record(
  missing: NoticeText[],
  folder: string,
  make: (entry: NoticeText, partial: string) => Promise<void>
) {
  await mkdir(folder, { recursive: true });
  for (const entry of missing) {
    // Never half a recording under its real name.
    const partial = join(folder, `partial-${entry.file}`);
    await make(entry, partial);
    await rename(partial, join(folder, entry.file));
  }
}

if (import.meta.main) {
  const [how] = process.argv.slice(2);
  const { server, local } = orExit(() => loadConfig(process.env));
  const setup = server ?? local;
  const folder = process.env.MOMO_NOTICES;
  const support = server?.support;
  const line = support?.line && { region: support.region, phone: support.line.phone };
  const texts = noticeTexts(support?.region ?? 'unknown', line, !!server);
  const shelf = noticeShelf(texts, folder);
  const missing = await shelf.missing();
  const say = async ({ spoken, language }: NoticeText, partial: string) => {
    const voice = language === 'en' ? 'Samantha' : 'Tingting';
    const format = ['--file-format=WAVE', '--data-format=LEI16@24000'];
    await promisify(execFile)('say', ['-v', voice, ...format, '-o', partial, spoken]);
  };
  const speech = async ({ spoken }: NoticeText, partial: string) => {
    const { minimax, aliyun } = (server?.speech ?? local?.externalSpeech)!;
    const service = minimax.step ? minimaxSpeech(minimax.step) : aliyun.step ? bailianSpeech(aliyun.step) : undefined;
    if (!service) throw new Error('没有配好的朗读服务');
    const { audio } = await service.synthesize(spoken, 'warm', service.defaults[0], AbortSignal.timeout(60_000));
    if (!audio) throw new Error('朗读服务没有返回声音');
    await writeFile(partial, audio);
  };
  if (!setup || (how !== '--list' && how !== '--speech' && how !== '--say')) {
    console.error(usage);
    process.exitCode = 1;
  } else if (how === '--list')
    for (const { language, id, file, spoken } of missing) console.log(`${language}/${id}\t${file}\n  ${spoken}\n`);
  else if (!folder) {
    console.error('还缺 MOMO_NOTICES（放录音的目录）');
    process.exitCode = 1;
  } else {
    await record(missing, folder, how === '--say' ? say : speech);
    const left = await shelf.missing();
    console.log(`录好 ${missing.length - left.length} 条，还缺 ${left.length} 条`);
    if (left.length) process.exitCode = 1;
  }
}
