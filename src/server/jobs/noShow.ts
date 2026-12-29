import "server-only";
import type { VisitsStore } from "./noShow-store";
import type { Job } from "./tick";

/**
 * Ends the bookings nobody came for, and closes those that are over. It reads only what the other jobs
 * saved in an earlier tick, or this one: when that is too old, the database leaves a booking alone.
 */
export function createVisits(store: VisitsStore): Job {
  return {
    name: "visits",
    everySeconds: 30,
    async run({ at, signal }) {
      const steps = await Promise.allSettled([
        store.endNoShows(at, signal),
        store.completeBookings(at, signal),
      ]);
      const problems = steps.flatMap((step) =>
        step.status === "fulfilled" ? step.value : [String(step.reason)],
      );
      if (problems.length > 0) throw new Error(problems.join("; "));
    },
  };
}
