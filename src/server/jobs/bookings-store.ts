import "server-only";
import { z } from "zod";
import type { Day } from "@/lib/time";
import { adminClient } from "@/server/db/admin";
import type { BookingRow } from "./gg-booking";

/** The row of `booking_sync_context` in 0010_booking_requests.sql. */
export const bookingsContext = z
  .object({
    sync_enabled: z.boolean(),
    utc_offset_minutes: z.int().nullable(),
    hours: z.array(
      z.object({
        weekday: z.int(),
        opens: z.string(),
        closes: z.string(),
        closed: z.boolean(),
      }),
    ),
    closures: z.array(z.iso.date().transform((date) => date as Day)),
    horizon_days: z.int(),
    near_at: z.coerce.date().nullable(),
    far_at: z.coerce.date().nullable(),
    far_next: z.iso
      .date()
      .transform((date) => date as Day)
      .nullable(),
    outbox_waits: z.boolean(),
    ended_requests: z.array(z.coerce.date()),
  })
  .transform((row) => ({
    syncEnabled: row.sync_enabled,
    schedule: {
      hours: row.hours,
      closures: row.closures,
      utcOffsetMinutes: row.utc_offset_minutes,
    },
    horizonDays: row.horizon_days,
    /** When today and tomorrow, and some of the days after them, were last read. */
    nearAt: row.near_at,
    farAt: row.far_at,
    /** The later day whose turn it is. */
    farNext: row.far_next,
    /** The outbox needs the calls more. */
    outboxWaits: row.outbox_waits,
    /** When the requests begin whose time is up, and that end after a last look in ggLeap. */
    endedRequests: row.ended_requests,
  }));
export type BookingsContext = z.output<typeof bookingsContext>;

export type BookingsAnswer = {
  rows: BookingRow[];
  /** Every id ggLeap named, also of a booking we could not read. */
  seen: string[];
  /** The starts for which nothing is missing from the answer, or null. */
  complete: { from: Date; to: Date } | null;
  near: boolean;
  /** After a turn of the later days: where the next one starts. */
  farNext: Day | null;
};

export type BookingsStore = {
  read(at: Date, signal: AbortSignal): Promise<BookingsContext>;
  /** `at` is before ggLeap was asked. Answers with all ggLeap ids that were missing twice. */
  save(at: Date, answer: BookingsAnswer, signal: AbortSignal): Promise<string[]>;
  endMissing(uuid: string, at: Date, signal: AbortSignal): Promise<void>;
};

export const missingIds = z.array(z.guid());

/** The store over the Data API. */
export const databaseBookingsStore: BookingsStore = {
  async read(at, signal) {
    const { data } = await adminClient(signal)
      .rpc("booking_sync_context", { p_at: at.toISOString() })
      .single()
      .throwOnError();
    return bookingsContext.parse(data);
  },
  async save(at, { rows, seen, complete, near, farNext }, signal) {
    const { data } = await adminClient(signal)
      .rpc("save_booking_sync", {
        p_at: at.toISOString(),
        p_bookings: rows,
        p_seen: seen,
        p_from: complete?.from.toISOString(),
        p_to: complete?.to.toISOString(),
        p_near: near,
        p_far_next: farNext ?? undefined,
      })
      .throwOnError();
    return missingIds.parse(data);
  },
  async endMissing(uuid, at, signal) {
    await adminClient(signal)
      .rpc("end_missing_booking", { p_uuid: uuid, p_at: at.toISOString() })
      .throwOnError();
  },
};
