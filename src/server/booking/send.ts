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
 * Sends a booking that staff just approved to ggLeap, while they wait: up to about 10 seconds. Call
 * it once, right after `decide_request` said `approved`. It never throws, it is safe next to the
 * outbox job (only one of them sends), and it sends nothing that nobody approved.
 *
 * - `confirmed`: ggLeap has it.
 * - `pending_sync`: not known yet. The job goes on trying.
 * - `failed`: the seats are free again. `stations` names those that were taken in ggLeap.
 */
export const sendBookingNow = outbox.sendNow;
