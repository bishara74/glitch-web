/* The two things the browser asks on its own. Neither is a server action: Next.js runs those one
   after another, so they would wait behind a Book call that hangs. */
import { z } from "zod";
import type { FindRequestResult } from "./createBookingTypes";

const answer = z.discriminatedUnion("status", [
  z.object({ status: z.literal("found"), id: z.string().min(1) }),
  z.object({ status: z.literal("none") }),
  z.object({ status: z.literal("unavailable"), signIn: z.literal(true).optional() }),
]);

/** Whether the request with this key arrived. Throws when nothing sensible came back. */
export async function findByFetch(key: string): Promise<FindRequestResult> {
  const response = await fetch("/api/booking/find", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key }),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return { status: "unavailable" };
  return answer.parse(await response.json());
}

/**
 * Whether our server can be reached now. Any answer counts: this one is a 405, which costs the
 * server nothing. Not the favicon, which some tools keep a page from fetching.
 */
export async function reachSite(): Promise<boolean> {
  try {
    await fetch("/api/booking/find", {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    return true;
  } catch {
    return false;
  }
}
