import "server-only";

import { logServerError } from "@/lib/log";
import { keepAlive } from "@/lib/serverless";

// On Vercel there's no long-running process for the timers that
// instrumentation.ts starts on a normal server, so their work runs here
// instead: from Vercel Cron (/api/cron/tick) and, at most every few minutes,
// after a signed-in page is served (tickSoon). Every step only does what is
// due, so running it more often than needed is harmless. Nightly backups are
// left out: Vercel's filesystem is temporary.

const STEPS: [name: string, run: () => Promise<unknown>][] = [
  ["job sweep", async () => (await import("@/lib/jobs/retention")).sweepFinishedJobs()],
  ["archive", async () => (await import("@/lib/archive")).archiveUntouched()],
  ["inbox check", async () => (await import("@/lib/google/sync")).scheduledCheck()],
  ["job agent schedule", async () => (await import("@/lib/agent/schedule")).startDueRun()],
  ["notifications", async () => (await import("@/lib/notifications/notify")).sendDueDeliveries()],
  ["daily notifications", async () => (await import("@/lib/notifications/daily")).runDailyCheck()],
  ["startups schedule", async () => (await import("@/lib/startups/schedule")).startDueStartupsRefresh()],
];

/** Runs every scheduled step once; a failing step is logged and the rest still run. */
export async function runScheduledTick(): Promise<{ step: string; ok: boolean }[]> {
  const results: { step: string; ok: boolean }[] = [];
  for (const [step, run] of STEPS) {
    try {
      await run();
      results.push({ step, ok: true });
    } catch (error) {
      logServerError(step, error);
      results.push({ step, ok: false });
    }
  }
  return results;
}

const TICK_EVERY_MS = 5 * 60_000;
const globalForTick = globalThis as unknown as { lastTickAt?: number };

/** Runs the tick in the background after this request, at most every few minutes per instance. */
export function tickSoon(): void {
  const now = Date.now();
  if (globalForTick.lastTickAt && now - globalForTick.lastTickAt < TICK_EVERY_MS) return;
  globalForTick.lastTickAt = now;
  keepAlive(runScheduledTick());
}
