import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { playable } from '@meetmomo/momo-llm';
import { errorCode, logger } from '@meetmomo/momo-probe/log';

// Voice samples on disk (MOMO-US-411): ordinary sound files that outlive a restart and can be copied to another
// machine as they are. One fixed sentence each, nothing a user said.

// By service, model and sound settings. The name comes first for whoever looks through the folder, and it keeps apart
// ids that a Mac or Windows would take for the same file: lovely_girl is a child, Lovely_Girl is not.
export function sampleFile(folder: string, config: string, name: string, id: string) {
  const safe = `${name} - ${id}`.replace(
    /[/\\:*?"<>|%\p{Cc}]/gu,
    character => `%${character.charCodeAt(0).toString(16).padStart(2, '0')}`
  );
  return join(folder, ...config.split('/'), `${safe}.wav`);
}
// Neither ever fails: without its file a sample is made again, and one that cannot be kept is still heard.
export async function readSample(file: string) {
  try {
    return playable(await readFile(file));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      logger.warn('voice_sample_unreadable', { error: errorCode(error) });
  }
}
export async function keepSample(file: string, audio: Uint8Array) {
  try {
    await mkdir(dirname(file), { recursive: true });
    // Never half a file under its real name.
    await writeFile(`${file}.partial`, audio);
    await rename(`${file}.partial`, file);
  } catch (error) {
    logger.warn('voice_sample_not_kept', { error: errorCode(error) });
  }
}
