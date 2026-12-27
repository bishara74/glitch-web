import { z } from "zod";

/** `private.booking_refusal` in 0007_bookings.sql, where each reason is explained. A test compares. */
export const refusalReasons = [
  "booking_off",
  "no_stations",
  "too_many_stations",
  "mixed_devices",
  "length_not_allowed",
  "too_soon",
  "too_far",
  "outside_hours",
  "start_not_offered",
  "station_unavailable",
  "station_taken",
  "station_in_use",
  "invalid_customer",
  "unknown_profile",
  "controllers_not_allowed",
  "customer_paused",
  "request_waiting",
  "too_many_bookings",
  "address_full",
  "key_reused",
  "not_found",
  "not_allowed",
  "too_late",
  "not_cancellable",
] as const;
export type RefusalReason = (typeof refusalReasons)[number];

/** `booking_status` in the database, from a request to its end. A test compares. */
export const bookingStatuses = [
  "requested",
  "pending_sync",
  "confirmed",
  "checked_in",
  "completed",
  "cancelled",
  "no_show",
  "failed",
  "refused",
  "expired",
] as const;

const time = z.iso.datetime({ offset: true }).transform((text) => new Date(text));

const refusal = z.object({
  ok: z.literal(false),
  reason: z.enum(refusalReasons),
  /** Every station with a problem; empty when the reason is about something else. */
  stations: z.array(z.string()),
  /** With `request_waiting`: the one that waits, when this customer may open its page. */
  waiting_id: z.uuid().optional(),
});
const refusalAnswer = refusal.transform(({ waiting_id, ...rest }) => ({
  ...rest,
  ...(waiting_id && { waitingId: waiting_id }),
}));

/** What `book_stations` and `cancel_booking` answer. */
export const bookingAnswer = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      id: z.uuid(),
      code: z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/),
      /** `requested` for a new one: staff have not said yes yet. */
      status: z.enum(bookingStatuses),
      starts_at: time,
      ends_at: time,
    })
    .transform(({ starts_at, ends_at, ...rest }) => ({
      ...rest,
      startsAt: starts_at,
      endsAt: ends_at,
    })),
  refusalAnswer,
]);
export type BookingAnswer = z.output<typeof bookingAnswer>;

/** What `hold_stations` answers. */
export const holdAnswer = z.discriminatedUnion("ok", [
  z
    .object({ ok: z.literal(true), expires_at: time })
    .transform(({ ok, expires_at }) => ({ ok, expiresAt: expires_at })),
  refusalAnswer,
]);
export type HoldAnswer = z.output<typeof holdAnswer>;
