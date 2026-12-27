import { z } from "zod";
import { decisionResults } from "./results";
import type { BookingRequest, DecidedRequest, RequestsData } from "@/features/admin/requests";

export const sampleOptions = z.object({
  state: z
    .enum([
      "mix",
      "question",
      "clash",
      "late",
      "old",
      "paused",
      "empty",
      "loading",
      "error",
      "denied",
      "signedout",
    ])
    .catch("mix"),
  /** What every press is answered with, instead of what suits the button. */
  answer: z.enum(decisionResults).optional().catch(undefined),
});

export type SampleState = z.output<typeof sampleOptions>["state"];

const minute = 60_000;
const ids = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
const ggleapBooking = "00000000-0000-4000-8000-0000000000aa";

export function sampleRequests(state: SampleState, now: Date): RequestsData {
  const at = (minutes: number) => new Date(now.getTime() + minutes * minute).toISOString();
  // 18:00 in the center today, in minutes. The sample's clock is fixed at UTC+2.
  const evening = new Date(now.getTime() + 120 * minute).setUTCHours(16, 0, 0, 0) / minute;
  const slot = (from: number, length: number) => ({
    startsAt: new Date((evening + from) * minute).toISOString(),
    endsAt: new Date((evening + from + length) * minute).toISOString(),
  });
  const request = (
    index: number,
    left: number,
    rest: Pick<
      BookingRequest,
      "code" | "customerName" | "customerPhone" | "device" | "stations" | "zone"
    > &
      Partial<BookingRequest>,
  ): BookingRequest => ({
    id: ids[index] ?? "",
    phoneVerified: true,
    pausedUntil: null,
    customerLocale: "ar",
    whatsappOptIn: true,
    controllers: null,
    requestedAt: at(left - 30),
    expiresAt: at(left),
    lookalike: null,
    clash: false,
    ...slot(0, 120),
    ...rest,
  });
  const pc = (...labels: string[]) => labels.map((label) => ({ id: `pc-${label}`, label }));

  const urgent = request(0, 4.2, {
    code: "K7QM4N",
    customerName: "رامي خليل",
    customerPhone: "+970599123456",
    phoneVerified: false,
    device: "pc",
    stations: pc("07", "08", "09"),
    zone: { ar: "PC عادي", en: "PC, regular" },
    // ?state=paused
    pausedUntil: state === "paused" ? at(3 * 24 * 60) : null,
  });
  const asked = request(1, 17, {
    code: "M2XD8R",
    customerName: "لينا حداد",
    customerPhone: "+970568444210",
    device: "pc",
    stations: pc("21", "22"),
    zone: { ar: "غرفة VIP 1", en: "VIP room 1" },
    lookalike: ggleapBooking,
    ...slot(60, 90),
  });
  const ps5 = request(2, 27.5, {
    code: "P9TF3K",
    customerName: "Sami Nasser",
    customerPhone: "+972522000111",
    device: "ps5",
    stations: [{ id: "ps5-6", label: "P6" }],
    zone: { ar: "غرف VIP PS5", en: "PS5 VIP rooms" },
    controllers: 2,
    ...slot(120, 60),
  });
  const clashing = { ...urgent, expiresAt: at(12), requestedAt: at(-18), clash: true };
  const waiting: Partial<Record<SampleState, BookingRequest[]>> = {
    mix: [urgent, asked, ps5],
    old: [urgent, asked, ps5],
    paused: [urgent, ps5],
    question: [{ ...asked, expiresAt: at(9), requestedAt: at(-21) }, ps5],
    clash: [clashing, ps5],
    late: [{ ...urgent, expiresAt: at(-1), requestedAt: at(-31) }, ps5],
  };

  const done = (
    n: number,
    ago: number,
    rest: Pick<DecidedRequest, "code" | "customerName" | "outcome"> & Partial<DecidedRequest>,
  ): DecidedRequest => ({
    id: `00000000-0000-4000-8000-00000000001${n}`,
    customerPhone: "+970599123456",
    customerLocale: "ar",
    whatsappOptIn: true,
    login: null,
    stationLabels: ["12"],
    refusalReason: null,
    decidedBy: null,
    inGgleap: false,
    decidedAt: at(-ago),
    ...slot(-60, 60),
    ...rest,
  });
  return {
    waiting: waiting[state] ?? [],
    recent:
      state === "empty"
        ? []
        : [
            done(1, 3, {
              code: "B4RT6H",
              customerName: "مجد سالم",
              outcome: "sending",
              decidedBy: "سارة",
            }),
            done(2, 26, {
              code: "H8NW2C",
              customerName: "نور عيسى",
              outcome: "confirmed",
              decidedBy: "عمر",
              stationLabels: ["P2"],
            }),
            done(3, 55, {
              code: "D3LA9V",
              customerName: "Yousef Awad",
              outcome: "confirmed",
              inGgleap: true,
              stationLabels: ["30", "31"],
            }),
            done(4, 130, {
              code: "Q6VC5J",
              customerName: "تالا مصلح",
              outcome: "refused",
              refusalReason: "phone_unreachable",
              decidedBy: "سارة",
            }),
            done(5, 210, { code: "J5ZE7P", customerName: "فادي حنا", outcome: "expired" }),
            done(6, 240, {
              code: "R3KD8M",
              customerName: "Dana Saleh",
              outcome: "confirmed",
              customerLocale: "en",
              login: "name_taken",
            }),
            done(7, 260, {
              code: "W2PX6T",
              customerName: "كريم داود",
              outcome: "confirmed",
              whatsappOptIn: false,
              login: "failed",
            }),
          ],
    asOf: now.toISOString(),
    utcOffsetMinutes: 120,
    // ?state=old: ggLeap was last read long ago.
    liveAt: at(state === "old" ? -12 : 0),
  };
}
