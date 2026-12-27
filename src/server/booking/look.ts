import "server-only";
import { z } from "zod";
import { adminClient } from "@/server/db/admin";
import { readBookings } from "@/server/ggleap";
import type { createApi } from "@/server/ggleap/api";
import { realTime, type GgleapDeps } from "@/server/ggleap/deps";
import { databaseBookingsStore, type BookingsStore } from "@/server/jobs/bookings-store";
import { bookingRow } from "@/server/jobs/gg-booking";

const SECOND = 1000;
const HALF_A_DAY = 12 * 3600 * SECOND;
/** Staff wait for it, so ggLeap gets this long. */
const LOOK_ENDS = 6 * SECOND;

/** The row of `request_look` in 0010_booking_requests.sql. */
export const requestTime = z
  .object({ asked_at: z.coerce.date(), starts_at: z.coerce.date(), ends_at: z.coerce.date() })
  .transform((row) => ({ at: row.asked_at, startsAt: row.starts_at, endsAt: row.ends_at }))
  .nullable();
type RequestTime = z.output<typeof requestTime>;

/**
 * The look in ggLeap before staff decide: whatever is there around the time of the request is taken
 * over as in the sync, so a request that somebody entered in ggLeap a moment ago is confirmed by that,
 * and a clash is known. It never throws. When ggLeap can't be read, staff decide without it.
 */
export function createRequestLook({
  api,
  store,
  readRequest,
  startTimer,
}: {
  api: Pick<ReturnType<typeof createApi>, "readBookings">;
  store: Pick<BookingsStore, "save">;
  /** Null: it does not wait any more, or the sync is off. */
  readRequest(bookingId: string, signal: AbortSignal): Promise<RequestTime>;
  startTimer: GgleapDeps["startTimer"];
}) {
  return async function look(bookingId: string): Promise<void> {
    const deadline = new AbortController();
    const stopTimer = startTimer(LOOK_ENDS, () => deadline.abort());
    const database = () => AbortSignal.timeout(4 * SECOND);
    try {
      const request = await readRequest(bookingId, database());
      if (!request) return;
      // What is in the way can have begun hours before.
      const from = new Date(request.startsAt.getTime() - HALF_A_DAY);
      const answer = await api.readBookings(
        { from, to: request.endsAt },
        { priority: "interactive", signal: deadline.signal },
      );
      if (!answer.ok) return;
      const byId = new Map(
        answer.data.map((booking) => [booking.BookingUuid.toLowerCase(), booking]),
      );
      const rows = [...byId.values()].flatMap((booking) => bookingRow(booking, request.at) ?? []);
      if (rows.length === 0) return;
      const seen = rows.map(({ uuid }) => uuid);
      // It says nothing about what is not in it: that is for the sync, which reads whole days.
      const found = { rows, seen, complete: null, near: false, farNext: null };
      await store.save(request.at, found, database());
    } catch (error) {
      console.error(
        JSON.stringify({ event: "request_look_failed", bookingId, error: String(error) }),
      );
    } finally {
      stopTimer();
    }
  };
}

export const lookForRequest = createRequestLook({
  api: { readBookings },
  store: databaseBookingsStore,
  startTimer: realTime.startTimer,
  async readRequest(bookingId, signal) {
    const { data } = await adminClient(signal)
      .rpc("request_look", { p_booking_id: bookingId })
      .maybeSingle()
      .throwOnError();
    return requestTime.parse(data);
  },
});
