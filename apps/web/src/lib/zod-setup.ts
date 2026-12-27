import { config } from 'zod';

// Zod can write itself faster code while the page runs. The live site forbids that to every script
// (the Content-Security-Policy in nginx/web-headers.conf), so tell Zod not to try. This has to run
// before the first form is created, so main.tsx imports it first.
config({ jitless: true });
