import { z } from "zod";
import type { FindRequestResult } from "@/features/booking/createBookingTypes";
import { findSentRequest } from "@/server/booking/find-request";

const body = z.object({ key: z.string() });

const answer = (result: FindRequestResult, status = 200) =>
  Response.json(result, { status, headers: { "Cache-Control": "no-store" } });

/** A browser says on every POST which site it is from. */
function isOurPage(headers: Headers): boolean {
  const origin = headers.get("origin") ?? "";
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  return URL.canParse(origin) && new URL(origin).host === host;
}

/**
 * Whether the request with this key arrived, as `findRequest` answers it. A route, because Next.js
 * runs server actions one after another, and this is asked while `createBooking` may still hang.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isOurPage(request.headers)) return answer({ status: "unavailable" }, 403);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return answer({ status: "unavailable" }, 400);
  return answer(await findSentRequest(parsed.data.key));
}
