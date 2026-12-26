import "server-only";
import { createBooking, deleteBooking, readBookings } from "@/server/ggleap";
import { realTime } from "@/server/ggleap/deps";
import { createOutbox } from "@/server/jobs/outbox";
import { databaseOutboxStore } from "@/server/jobs/outbox-store";

export type { SendOutcome } from "@/server/jobs/outbox";

const outbox = createOutbox({
  api: { readBookings, createBooking, deleteBooking },
  store: databaseOutboxStore,
  startTimer: realTime.startTimer,
});

export const outboxJob = outbox.job;

/**
 * Sends a booking that `bookStations` just made to ggLeap, while the customer waits: up to about 10
 * seconds. Call it once, right after booking. It never throws, and it is safe next to the outbox
 * job: only one of them sends.
 *
 * - `confirmed`: ggLeap has it.
 * - `pending_sync`: not known yet. The job goes on trying, so show "confirming" and watch the booking.
 * - `failed`: the seats are free again. `stations` names those that were taken in ggLeap.
 */
export const sendBookingNow = outbox.sendNow;
