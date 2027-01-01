import { connect, isLocalUser } from '@meetmomo/momo-database';
import { chatCompletionsProvider, chatTranscription } from '@meetmomo/momo-llm';
import { createEngine } from './chat/engine.js';
import { places } from './chat/places.js';
import { forConsole, regionBlockers } from './chat/signup.js';
import { loadConfig } from './config.js';

// momo.sh runs this inside the running API before it opens signup (MOMO-US-404), so the settings are the ones in force.
// One line per thing that is not ready yet. Nothing printed and no error means it may be opened. With several regions
// one that is ready is enough, because an invitation for any other is refused until that one is ready too. With `restored`
// it leaves out what has to wait until the console is open again.
const { server, database } = loadConfig(process.env);
if (!server) console.log('- 现在不是服务器模式');
else {
  const db = connect(database.url, 1);
  try {
    const { support, transcription, models, placement } = server;
    const engine = createEngine(db, chatCompletionsProvider(models.reply), isLocalUser);
    if (support)
      engine.support = {
        region: support.region,
        ...(support.line ? { line: { region: support.region, phone: support.line.phone } } : {})
      };
    if (transcription && 'external' in transcription)
      engine.externalTranscription = chatTranscription(transcription.external);
    const waits: readonly string[] = process.argv[2] === 'restored' ? forConsole : [];
    const all = await regionBlockers(server, places(db, engine, placement));
    const found = [...all].map(([region, gaps]) => [region, gaps.filter(gap => !waits.includes(gap))] as const);
    if (found.every(([, gaps]) => gaps.length))
      for (const [region, gaps] of found)
        for (const gap of gaps) console.log(found.length > 1 ? `- ${region}：${gap}` : `- ${gap}`);
  } finally {
    await db.$client.end();
  }
}
