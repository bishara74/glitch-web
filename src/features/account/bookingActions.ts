"use server";

import { z } from "zod";
import { forgetBrowser, thisBrowser } from "@/server/booking/browser";
import { readOwnBooking } from "@/server/booking/own-booking";
import { countCancel } from "@/server/booking/request-limits";
import { cancelBooking } from "@/server/booking/store";
import { withDeadline } from "@/server/db/deadline";
import { currentUser } from "@/server/db/server";
import type { CancelMyBookingResult } from "./bookingTypes";

const refuse = (
  reason: Extract<CancelMyBookingResult, { ok: false }>["reason"],
): CancelMyBookingResult => ({ ok: false, reason });

/**
 * Cancels a booking of the signed-in account, or one that this browser made without an account.
 * Somebody else's is `not_found`, as one that does not exist. The seats are free at once, and the
 * outbox takes it out of ggLeap. `unavailable`: nobody knows, and the same call again is safe.
 */
export async function cancelMyBooking(id: string): Promise<CancelMyBookingResult> {
  try {
    // Anybody can call this with anything.
    const parsed = z.uuid().safeParse(id);
    if (!parsed.success) return refuse("not_found");
    const bookingId = parsed.data;
    const [user, browser] = await Promise.all([currentUser(), thisBrowser()]);
    const customer = user
      ? ({ by: "account", value: user.id } as const)
      : browser && ({ by: "browser", value: browser.mark } as const);
    if (!customer) return refuse("not_found");
    return await withDeadline(8000, async (signal) => {
      if (!(await countCancel(customer, signal))) {
        // "Too many" must not hide that an earlier try, whose answer was lost, did it.
        const viewer = { userId: user?.id ?? null, browser: browser?.mark ?? null };
        const booking = await readOwnBooking(viewer, { id: bookingId }, signal);
        return booking?.status === "cancelled" ? { ok: true } : refuse("too_many_requests");
      }
      const answer = await cancelBooking(
        { bookingId, by: "customer", actorId: user?.id, browser: browser?.mark },
        signal,
      );
      if (answer.ok) return { ok: true };
      switch (answer.reason) {
        case "too_late":
        case "not_cancellable":
        case "not_found":
          return refuse(answer.reason);
        default:
          throw new Error("Not an answer to a customer who cancels");
      }
    });
  } catch (error) {
    // Never the message: Postgres can repeat a name or a phone in it.
    console.error("Booking not cancelled:", error instanceof Error ? error.name : "unknown");
    return refuse("unavailable");
  }
}

/**
 * For a shared computer: takes this browser's secret away, so that nobody sees or cancels from here
 * what was booked here without an account. It cancels nothing, and a session stays as it is.
 */
export async function forgetThisBrowser(): Promise<{ ok: boolean }> {
  try {
    await forgetBrowser();
    return { ok: true };
  } catch (error) {
    console.error("Browser not forgotten:", error instanceof Error ? error.name : "unknown");
    return { ok: false };
  }
}
