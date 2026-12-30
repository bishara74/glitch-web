import { outboxJob } from "@/server/booking/send";
import { deleteExpiredHolds, endExpiredRequests } from "@/server/booking/store";
import {
  checkUsername,
  createUser,
  getBooking,
  getBookings,
  getConsoles,
  getMachines,
  getUserDetails,
} from "@/server/ggleap";
import { realTime } from "@/server/ggleap/deps";
import { databaseBookingsStore } from "./bookings-store";
import { databaseLiveStore } from "./live-store";
import { createLogins } from "./logins";
import { databaseLoginsStore } from "./logins-store";
import { createVisits } from "./noShow";
import { databaseVisitsStore } from "./noShow-store";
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

/**
 * Gives back seats that wait for nobody any more. An expired hold blocks no booking, but until its row
 * is gone the map shows the seat as booked. A request ends here also while the sync is off.
 */
const holds: Job = {
  name: "holds",
  everySeconds: 30,
  async run({ signal }) {
    const results = await Promise.allSettled([
      deleteExpiredHolds(signal),
      endExpiredRequests(signal),
    ]);
    const failed = results.flatMap((each) => (each.status === "rejected" ? [each.reason] : []));
    if (failed.length > 0) throw new Error(failed.map(String).join("; "));
  },
};

const bookings = createBookingSync({
  api: { getBookings, getBooking },
  store: databaseBookingsStore,
  startTimer: realTime.startTimer,
});

const logins = createLogins({
  api: { checkUsername, createUser, getUserDetails },
  store: databaseLoginsStore,
  startTimer: realTime.startTimer,
});

const visits = createVisits(databaseVisitsStore);

/** Every job the tick runs. They run at the same time, so none may count on another's result. */
export const jobs: readonly Job[] = [clock, live, holds, outboxJob, bookings, logins.job, visits];
