// zod tries out `new Function` when the first schema is built, to see whether it may compile the others. The
// Content-Security-Policy of our pages forbids it, and the browser reports the attempt as an error on every visit. zod
// reads this setting while it loads, so this has to be the first import of every page.
Object.assign(globalThis, { __zod_globalConfig: { jitless: true } });
