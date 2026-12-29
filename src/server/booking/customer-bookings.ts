import "server-only";
import { connection } from "next/server";
import { withDeadline } from "@/server/db/deadline";
import { currentUser } from "@/server/db/server";
import { thisBrowser } from "./browser";
import { readPlaces, toCustomerRequest, type CustomerRequest } from "./customer-request";
import { readOwnBookings } from "./own-booking";

export type CustomerBookings =
  | {
      status: "ready";
      /** False: these are only the ones that this browser made without an account. */
      isSignedIn: boolean;
      /** Waiting or confirmed, and not over. Soonest first. */
      upcoming: CustomerRequest[];
      /** Everything else, newest first, 50 at most. */
      past: CustomerRequest[];
      /** How long before the start a confirmed booking can still be cancelled. */
      cutoffMinutes: number;
      /** When this was read, as an ISO text in UTC. */
      asOf: string;
    }
  /** Neither a session nor a browser that we know. */
  | { status: "signed_out" }
  | { status: "unavailable" };

/**
 * The bookings of the account, together with those that this browser made without one: exactly what
 * `customerRequest` opens. It never throws.
 */
export async function customerBookings(): Promise<CustomerBookings> {
  // A page being prerendered stops here: this is never part of the build.
  await connection();
  try {
    const [user, browser] = await Promise.all([currentUser(), thisBrowser()]);
    if (!user && !browser) return { status: "signed_out" };
    const viewer = { userId: user?.id ?? null, browser: browser?.mark ?? null };
    // Before the reading, so that nothing here is older than it says.
    const asOf = new Date().toISOString();
    const [found, places] = await withDeadline(5000, (signal) =>
      Promise.all([readOwnBookings(viewer, signal), readPlaces(signal)]),
    );
    return {
      status: "ready",
      isSignedIn: user !== null,
      upcoming: found.upcoming.map((booking) => toCustomerRequest(booking, places, asOf)),
      past: found.past.map((booking) => toCustomerRequest(booking, places, asOf)),
      cutoffMinutes: found.cutoff_minutes,
      asOf,
    };
  } catch (error) {
    // Never the message: Postgres can repeat a name or a phone in it.
    console.error("Bookings not read:", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}
