import { config } from 'zod';

// Zod tries `new Function` once to see whether it may compile its checks. The content policy of the Pages site
// (public/_headers) forbids that, and the browser reports the attempt as an error. Imported first, before any schema
// is made.
config({ jitless: true });
