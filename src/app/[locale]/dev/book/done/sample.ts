import { z } from "zod";
import type { CustomerRequest, CustomerRequestAnswer } from "@/server/booking/customer-request";

export const sampleStates = [
  "waiting",
  "notime",
  "checking",
  "confirmed",
  "booked",
  "arrived",
  "racing",
  "preparing",
  "atcounter",
  "refused",
  "expired",
  "failed",
  "cancelled",
  "over",
  "noshow",
  "notfound",
  "signedout",
  "unavailable",
  "loading",
] as const;
export type SampleState = (typeof sampleStates)[number];

export const sampleDoneOptions = z.object({
  state: z.enum(sampleStates).catch("waiting"),
  earlier: z.string().catch(""),
});

const pc = (label: string) => ({ id: `pc-${label}`, label });

/** The request of the approved pictures: VIP room 1 on Thursday 19 November, 20:00 to 22:00. */
const asked: CustomerRequest = {
  id: "00000000-0000-4000-8000-000000000001",
  code: "K7M2PQ",
  state: "waiting",
  refusalReason: null,
  device: "pc",
  stations: [pc("20"), pc("21"), pc("22")],
  zone: { ar: "غرفة VIP 1", en: "VIP room 1" },
  floor: 0,
  startsAt: "2026-11-19T18:00:00.000Z",
  endsAt: "2026-11-19T20:00:00.000Z",
  controllers: null,
  login: null,
  expiresAt: "2026-11-19T14:05:00.000Z",
  cancel: { state: "open", until: null },
  lateMinutes: null,
  asOf: "2026-11-19T13:35:00.000Z",
};

/** Confirmed, and cancellable until 45 minutes before the start. */
const cancellable = { state: "open", until: "2026-11-19T17:15:00.000Z" } as const;
const closed = { state: "closed", until: null } as const;

/** Booked, and nobody has come yet. */
const booked: Partial<CustomerRequest> = {
  state: "confirmed",
  expiresAt: null,
  cancel: cancellable,
  lateMinutes: 15,
};

const wheel: Partial<CustomerRequest> = {
  ...booked,
  device: "race",
  stations: [{ id: "race-1", label: "R1" }],
  zone: { ar: "سباق", en: "Steering wheel (racing)" },
  endsAt: "2026-11-19T18:30:00.000Z",
};

const changes: Record<
  Exclude<SampleState, "notfound" | "signedout" | "unavailable" | "loading">,
  Partial<CustomerRequest>
> = {
  waiting: {},
  notime: { expiresAt: null },
  checking: { expiresAt: "2026-11-19T13:30:00.000Z" },
  confirmed: { ...booked, login: { state: "ready", username: "rami_k" } },
  booked,
  arrived: { state: "confirmed", expiresAt: null, cancel: closed },
  preparing: { ...booked, login: { state: "preparing", username: "rami_k" } },
  atcounter: { ...booked, login: { state: "at_counter", username: "rami_k" } },
  racing: wheel,
  refused: { state: "refused", cancel: closed, refusalReason: "center_closed", expiresAt: null },
  expired: { state: "expired", cancel: closed, expiresAt: null },
  failed: { state: "failed", cancel: closed, expiresAt: null },
  cancelled: { state: "cancelled", cancel: closed, expiresAt: null },
  over: { state: "over", cancel: closed, expiresAt: null },
  noshow: { state: "no_show", cancel: closed, expiresAt: null },
};

export function sampleAnswer(state: Exclude<SampleState, "loading">): CustomerRequestAnswer {
  if (state === "notfound") return { status: "not_found" };
  if (state === "signedout") return { status: "signed_out" };
  if (state === "unavailable") return { status: "unavailable" };
  return { status: "ready", request: { ...asked, ...changes[state] } };
}
