import { NextResponse } from "next/server";

import { getJob, isFinished, subscribeJob, type JobView } from "@/lib/jobs/runner";
import { route } from "@/lib/route";
import { serverless } from "@/lib/serverless";

/** Keeps proxies from closing a quiet stream while a local model thinks. */
const HEARTBEAT_MS = 15_000;
/**
 * On Vercel the job may run in another instance, whose changes never reach
 * this one's listeners, so the stream also reads the job this often.
 */
const POLL_MS = 2_000;

// Long enough to follow most jobs; the page reconnects when a stream ends early.
export const maxDuration = 300;

/**
 * A job's progress as Server-Sent Events (E6-7): its state now, then after
 * every change, until it's done or failed.
 */
export const GET = route<RouteContext<"/api/jobs/[id]/events">>(async (request, { params }) => {
  const { id } = await params;
  if (!(await getJob(id))) return NextResponse.json({ error: "That job doesn't exist." }, { status: 404 });
  const encoder = new TextEncoder();
  let stop = () => {};

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const heartbeat = setInterval(() => controller.enqueue(encoder.encode(": still working\n\n")), HEARTBEAT_MS);
      let last = "";
      const poll = serverless
        ? setInterval(() => {
            void getJob(id)
              .then((job) => (job ? send(job) : stop()))
              .catch(() => {});
          }, POLL_MS)
        : null;
      stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        if (poll) clearInterval(poll);
        unsubscribe();
        controller.close();
      };
      const send = (job: JobView) => {
        if (closed) return;
        const data = JSON.stringify(job);
        // Polling reads the same state again and again: only changes go out.
        if (data === last) return;
        last = data;
        controller.enqueue(encoder.encode(`data: ${data}\n\n`));
        if (isFinished(job)) stop();
      };
      // Listen before reading, so a change in between isn't missed.
      const unsubscribe = subscribeJob(id, send);
      request.signal.addEventListener("abort", () => stop(), { once: true });
      const job = await getJob(id);
      if (job) send(job);
      else stop();
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      // Tells nginx (CapRover) not to buffer the stream.
      "x-accel-buffering": "no",
    },
  });
});
