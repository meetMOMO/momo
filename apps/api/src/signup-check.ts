import { signupBlockers } from './chat/signup.js';
import { loadConfig } from './config.js';

// momo.sh runs this inside the running API before it opens signup (MOMO-US-404), so the settings are the ones in force.
// One line per thing that is not ready yet. Nothing printed and no error means it may be opened.
const { server } = loadConfig(process.env);
const blockers = server ? signupBlockers(server) : ['现在不是服务器模式'];
for (const blocker of blockers) console.log(`- ${blocker}`);
