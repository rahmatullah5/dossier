import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { runScheduledTick } from "@/lib/scheduled-tick";

// Vercel Cron's call (vercel.json), with `Authorization: Bearer $CRON_SECRET`.
// Jobs it starts keep the function alive until they finish (keepAlive).
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  return NextResponse.json({ steps: await runScheduledTick() });
}
