import { outboxJob } from "@/server/booking/send";
import { deleteExpiredHolds } from "@/server/booking/store";
import { getBooking, getBookings, getConsoles, getMachines } from "@/server/ggleap";
import { realTime } from "@/server/ggleap/deps";
import { databaseBookingsStore } from "./bookings-store";
import { databaseLiveStore } from "./live-store";
import { createBookingSync } from "./syncBookings";
import { createLiveSync } from "./syncLive";
import type { Job } from "./tick";

/** Does nothing. Its row in `gg_sync_state` moves every 30 seconds for as long as the clock runs. */
const clock: Job = { name: "clock", everySeconds: 30, run: async () => {} };

const live = createLiveSync({
  api: { getMachines, getConsoles },
  store: databaseLiveStore,
  startTimer: realTime.startTimer,
});

/** An expired hold blocks no booking, but until its row is gone the map shows the seat as booked. */
const holds: Job = {
  name: "holds",
  everySeconds: 30,
  run: ({ signal }) => deleteExpiredHolds(signal),
};

const bookings = createBookingSync({
  api: { getBookings, getBooking },
  store: databaseBookingsStore,
  startTimer: realTime.startTimer,
});

/** Every job the tick runs. They run at the same time, so none may count on another's result. */
export const jobs: readonly Job[] = [clock, live, holds, outboxJob, bookings];
