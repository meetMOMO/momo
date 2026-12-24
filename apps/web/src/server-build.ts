// `vite build --mode server` makes the page that goes with the server profile of the API (MOMO-US-401). That API has
// only the real chat, under /api/local. Whatever differs from the developer page branches on this one flag.
export const serverBuild = import.meta.env.MODE === 'server';

import { onServer, type Changes, type Wording } from '@meetmomo/momo-wording';
export { onServer, type Changes, type Wording };

export const forBuild = <T>(wording: Wording<T>) => (serverBuild ? onServer(wording) : wording.table);
