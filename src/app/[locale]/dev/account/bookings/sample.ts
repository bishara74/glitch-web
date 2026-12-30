import { z } from "zod";
import type { BookingsAnswer } from "@/features/account/bookings/types";
import type { CustomerRequest } from "@/server/booking/customer-request";
import { sampleAnswer } from "../../book/done/sample";

export const sampleBookingsStates = [
  "list",
  "toolate",
  "empty",
  "guest",
  "signedout",
  "unavailable",
  "loading",
] as const;
export type SampleBookingsState = (typeof sampleBookingsStates)[number];

export const sampleAnswers = [
  "ok",
  "slow",
  "too_late",
  "not_cancellable",
  "not_found",
  "too_many_requests",
  "unavailable",
  "lost",
] as const;
export type SampleCancel = (typeof sampleAnswers)[number];

export const sampleBookingsOptions = z.object({
  state: z.enum(sampleBookingsStates).catch("list"),
  cancel: z.enum(sampleAnswers).catch("ok"),
  forget: z.enum(["ok", "fails"]).catch("ok"),
});

const asOf = "2026-11-19T13:35:00.000Z";

function request(
  state: "confirmed" | "waiting" | "racing" | "cancelled" | "refused" | "over" | "noshow",
) {
  const answer = sampleAnswer(state);
  if (answer.status !== "ready") throw new Error("Not a booking");
  return answer.request;
}

function booking(
  n: number,
  code: string,
  base: CustomerRequest,
  startsAt: string,
  cancel?: CustomerRequest["cancel"],
): CustomerRequest {
  const length = Date.parse(base.endsAt) - Date.parse(base.startsAt);
  return {
    ...base,
    id: `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`,
    code,
    startsAt,
    endsAt: new Date(Date.parse(startsAt) + length).toISOString(),
    cancel: cancel ?? base.cancel,
    lateMinutes: cancel?.state === "closed" ? null : base.lateMinutes,
  };
}

const before = (startsAt: string): CustomerRequest["cancel"] => ({
  state: "open",
  until: new Date(Date.parse(startsAt) - 45 * 60_000).toISOString(),
});

const tonight = "2026-11-19T18:00:00.000Z";
const friday = "2026-11-20T15:00:00.000Z";

const upcoming = [
  booking(1, "K7M2PQ", request("confirmed"), tonight, before(tonight)),
  booking(2, "R4TX9D", request("waiting"), friday, { state: "open", until: null }),
];

const past = [
  // Finished: its time has passed and it was closed.
  booking(3, "W2NH6C", { ...request("racing"), state: "over" }, "2026-11-17T16:00:00.000Z", {
    state: "closed",
    until: null,
  }),
  // Nobody came in time.
  booking(6, "H3PZ8G", request("noshow"), "2026-11-16T17:00:00.000Z"),
  booking(4, "B8QJ3F", request("cancelled"), "2026-11-15T14:00:00.000Z"),
  booking(5, "M5DK7V", request("refused"), "2026-11-12T17:00:00.000Z"),
];

export function sampleBookings(state: Exclude<SampleBookingsState, "loading">): BookingsAnswer {
  if (state === "signedout") return { status: "signed_out" };
  if (state === "unavailable") return { status: "unavailable" };
  const ready = {
    status: "ready" as const,
    isSignedIn: state !== "guest",
    upcoming,
    past,
    cutoffMinutes: 45,
    asOf,
  };
  if (state === "empty") return { ...ready, upcoming: [], past: [] };
  if (state !== "toolate") return ready;
  const soon = "2026-11-19T14:00:00.000Z";
  const late = booking(1, "K7M2PQ", request("confirmed"), soon, {
    state: "too_late",
    until: before(soon).until,
  });
  return { ...ready, upcoming: [late] };
}
