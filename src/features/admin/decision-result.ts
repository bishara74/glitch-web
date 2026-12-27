/** Why staff refuse a request. `request_refusal` in the database; a test compares. */
export const requestRefusals = [
  "seats_not_available",
  "center_closed",
  "phone_unreachable",
  "other",
] as const;
export type RequestRefusal = (typeof requestRefusals)[number];

/** What became of a request after `decideRequest`. */
export type DecisionResult =
  /** ggLeap has it. */
  | "confirmed"
  /** Approved. ggLeap has not answered yet. */
  | "sending"
  /** Approved, and ggLeap refused it. The seats are free again. */
  | "failed"
  | "refused"
  /** It was to be refused, but staff had entered it in ggLeap, so it is confirmed. */
  | "in_ggleap"
  | "already_decided"
  /** ggLeap has a booking on the same seats and times. First: is it the same one? */
  | "needs_answer"
  /** It is not the same one. The answer is kept, and the request still waits. */
  | "noted"
  /** The question is not open any more: that booking changed, or somebody answered. */
  | "changed"
  /** Its time ran out. */
  | "expired"
  /** Somebody else's booking in ggLeap is on one of the seats. The request still waits. */
  | "clash"
  | "forbidden"
  | "invalid"
  | "unavailable";
