/** What `cancelMyBooking` answers. */
export type CancelMyBookingResult =
  /** It is cancelled, now or already before. */
  | { ok: true }
  | {
      ok: false;
      reason:
        /** Staff said yes, and the start is too near. */
        | "too_late"
        /** It is over, refused, they have arrived, and so on. */
        | "not_cancellable"
        /** No such booking, or somebody else's. */
        | "not_found"
        | "too_many_requests"
        /** Nobody knows whether it is cancelled. The same call again is safe. */
        | "unavailable";
    };
