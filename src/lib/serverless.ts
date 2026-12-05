import "server-only";

import { waitUntil } from "@vercel/functions";

// Dossier is built for one long-running server. On Vercel each request runs
// in a function that may freeze once its response is sent, so work started in
// the background has to tell the platform to wait for it, and the in-process
// timers are replaced by /api/cron/tick (see src/lib/scheduled-tick.ts).

/** Running on Vercel's serverless functions rather than as one server. */
export const serverless = Boolean(process.env.VERCEL);

/** Keeps the function alive until `promise` settles; a no-op on a normal server. */
export function keepAlive(promise: Promise<unknown>): void {
  if (!serverless) return;
  try {
    waitUntil(promise.catch(() => {}));
  } catch {
    // Outside a request (e.g. at startup) there's nothing to extend.
  }
}
