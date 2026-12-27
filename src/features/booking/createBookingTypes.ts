import type { RefusalReason } from "@/server/booking/answers";

export type BookingRefusal = RefusalReason;

/** Who is booking is not in here: the server takes it from the session. */
export type CreateBookingInput = {
  /** A uuid made when the sheet opens. Send the same one again after `unavailable`. */
  idempotencyKey: string;
  stationIds: string[];
  /** ISO, with "Z" or an offset. */
  startsAt: string;
  endsAt: string;
  /** 1 to 4 for PS5, null for everything else. */
  controllers: number | null;
};

export type CreateBookingResult =
  /** The request is with staff. It is not a confirmed booking yet. */
  | { ok: true; id: string }
  | {
      ok: false;
      reason:
        | BookingRefusal
        /** Nobody is signed in. */
        | "sign_in_needed"
        /** The profile has no name or no phone. */
        | "details_needed"
        | "too_many_requests"
        /** Not something our page sends. */
        | "invalid"
        /** Nobody knows whether the request was made. The same key finds out. */
        | "unavailable";
      /** The stations the reason is about; empty when it is about something else. */
      stations: string[];
    };
