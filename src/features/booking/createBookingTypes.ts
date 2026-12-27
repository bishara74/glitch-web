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

/** Whether a request with this key arrived. */
export type FindRequestResult =
  /** The customer's own, in whatever state it is. */
  | { status: "found"; id: string }
  /** None was made, and none is on its way. */
  | { status: "none" }
  /** Not known: an earlier try may still land, nobody is signed in, or no answer. */
  | {
      status: "unavailable";
      /** This browser sent it signed in, and nobody is signed in now: signing in tells. */
      signIn?: true;
    };

export type CreateBookingResult =
  /**
   * The request was made. It is not a confirmed booking, and when the key is used again it may have
   * been refused, expired or cancelled since: its page, with `customerRequest`, tells how it stands.
   */
  | { ok: true; id: string }
  | {
      ok: false;
      reason:
        | BookingRefusal
        /** Nobody is signed in. */
        | "sign_in_needed"
        /** The profile has no name or no phone. */
        | "details_needed"
        /** Only from the details screen: the browser kept no cookie of ours. Surely not sent. */
        | "cookies_needed"
        /** Surely not sent. When an earlier try may still land, it is `unavailable`. */
        | "too_many_requests"
        /** Not something our page sends. */
        | "invalid"
        /** Nobody knows whether the request was made. The same key finds out. */
        | "unavailable";
      /** The stations the reason is about; empty when it is about something else. */
      stations: string[];
      /** Only with `request_waiting`: the customer's waiting request, when this browser may open its page. */
      waitingId?: string;
    };
