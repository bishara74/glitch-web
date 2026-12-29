import "server-only";
import { z } from "zod";
import type { FindRequestResult } from "@/features/booking/createBookingTypes";
import { withDeadline } from "@/server/db/deadline";
import { currentUser } from "@/server/db/server";
import { rememberBrowser, thisBrowser } from "./browser";
import { lookForRequest } from "./request";

/** `findRequest`, for the action and for `/api/booking/find`. It never throws. */
export async function findSentRequest(idempotencyKey: unknown): Promise<FindRequestResult> {
  try {
    const parsed = z.uuid().safeParse(idempotencyKey);
    if (!parsed.success) return { status: "none" };
    const [user, browser] = await Promise.all([currentUser(), thisBrowser()]);
    if (!user && !browser) {
      // With a cookie the next press gets a real answer, so this one never stays the last.
      await rememberBrowser();
      return { status: "unavailable" };
    }
    const viewer = { userId: user?.id ?? null, browser };
    return await withDeadline(5000, (signal) => lookForRequest(parsed.data, viewer, signal));
  } catch (error) {
    console.error("Request not looked up:", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}
