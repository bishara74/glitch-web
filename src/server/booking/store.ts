import "server-only";
import { adminClient } from "@/server/db/admin";
import { bookingAnswer, holdAnswer, type BookingAnswer, type HoldAnswer } from "./answers";

/*
 * The functions of 0007_bookings.sql and 0010_booking_requests.sql over the Data API. A refusal is an answer; what throws is a
 * fault: no database, or a mistake in the call. After a fault nobody knows whether the booking was
 * made, so ask again with the same idempotency key.
 */

export type Choice = { stationIds: readonly string[]; startsAt: Date; endsAt: Date };

export type BookStationsInput = Choice & {
  /** One for each time the booking sheet opens. The same request with it gives the same booking. */
  idempotencyKey: string;
  customerName: string;
  /** E.164, "+970591234567". */
  customerPhone: string;
  /** From the session, never from the browser. */
  profileId?: string;
  /** 1 to 4 for PS5, and only for PS5. */
  controllers?: number;
  /** The hold this booking takes the place of. */
  holdKey?: string;
};

export type CancelBookingInput = {
  bookingId: string;
  by: "customer" | "staff";
  /**
   * Who is signed in, from the session. Without it, check first that a customer may do this: they
   * came with the booking's code. With it, somebody else's booking is `not_found`.
   */
  actorId?: string;
  /** The customer can read it. */
  reason?: string;
};

/** Makes a request. Its seats are taken, and nothing reaches ggLeap until staff say yes. */
export async function bookStations(
  input: BookStationsInput,
  signal?: AbortSignal,
): Promise<BookingAnswer> {
  const { data } = await adminClient(signal)
    .rpc("book_stations", {
      p_idempotency_key: input.idempotencyKey,
      p_station_ids: [...input.stationIds],
      p_starts_at: input.startsAt.toISOString(),
      p_ends_at: input.endsAt.toISOString(),
      p_customer_name: input.customerName,
      p_customer_phone: input.customerPhone,
      p_profile_id: input.profileId,
      p_controllers: input.controllers,
      p_hold_key: input.holdKey,
    })
    .throwOnError();
  return bookingAnswer.parse(data);
}

export async function holdStations(
  { holdKey, ...choice }: Choice & { holdKey: string },
  signal?: AbortSignal,
): Promise<HoldAnswer> {
  const { data } = await adminClient(signal)
    .rpc("hold_stations", {
      p_hold_key: holdKey,
      p_station_ids: [...choice.stationIds],
      p_starts_at: choice.startsAt.toISOString(),
      p_ends_at: choice.endsAt.toISOString(),
    })
    .throwOnError();
  return holdAnswer.parse(data);
}

export async function cancelBooking(
  { bookingId, by, actorId, reason }: CancelBookingInput,
  signal?: AbortSignal,
): Promise<BookingAnswer> {
  const { data } = await adminClient(signal)
    .rpc("cancel_booking", {
      p_booking_id: bookingId,
      p_by: by,
      p_actor: actorId,
      p_reason: reason,
    })
    .throwOnError();
  return bookingAnswer.parse(data);
}

/** Gives back the seats of expired holds. They blocked nobody, but the map still showed them. */
export async function deleteExpiredHolds(signal: AbortSignal): Promise<void> {
  await adminClient(signal).rpc("delete_expired_holds").throwOnError();
}

/**
 * Ends the requests whose time is up and that could not be looked up in ggLeap any more. The bookings
 * job ends the others as soon as it has looked.
 */
export async function endExpiredRequests(signal: AbortSignal): Promise<void> {
  await adminClient(signal).rpc("end_expired_requests").throwOnError();
}
