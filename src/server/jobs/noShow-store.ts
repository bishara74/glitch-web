import "server-only";
import { adminClient } from "@/server/db/admin";
import { problemList } from "./live-store";

/** Each answers with what went wrong, by booking. The database decides, and does all of it. */
export type VisitsStore = {
  /** Confirmed bookings past their deadline: a no-show, checked in, or left for the next look. */
  endNoShows(at: Date, signal: AbortSignal): Promise<string[]>;
  /** Bookings past their end. */
  completeBookings(at: Date, signal: AbortSignal): Promise<string[]>;
};

/** The store over the Data API, through the functions of 0015_visits.sql. */
export const databaseVisitsStore: VisitsStore = {
  async endNoShows(at, signal) {
    const { data } = await adminClient(signal)
      .rpc("end_no_shows", { p_at: at.toISOString() })
      .throwOnError();
    return problemList.parse(data);
  },
  async completeBookings(at, signal) {
    const { data } = await adminClient(signal)
      .rpc("complete_bookings", { p_at: at.toISOString() })
      .throwOnError();
    return problemList.parse(data);
  },
};
