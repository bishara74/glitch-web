import "server-only";
import { headers } from "next/headers";
import { connection } from "next/server";
import { z } from "zod";
import { otpClientAddress } from "@/features/account/otpLimits";
import type { RequestRefusal } from "@/features/admin/decision-result";
import { withDeadline } from "@/server/db/deadline";
import { currentUser, userClient } from "@/server/db/server";
import type { bookingStatuses } from "./answers";
import { thisBrowser } from "./browser";
import { bookingCode } from "./code";
import { findIdByCode, readOwnBooking, type OwnBooking, type Viewer } from "./own-booking";
import { countCodeLookup } from "./request-limits";

/** How a request stands, in the customer's words. Only `confirmed` means that the seats are theirs. */
export type CustomerRequestState =
  "waiting" | "confirmed" | "refused" | "expired" | "cancelled" | "failed" | "no_show" | "over";

export type CustomerRequest = {
  id: string;
  code: string;
  state: CustomerRequestState;
  /** Only when it was refused. */
  refusalReason: RequestRefusal | null;
  device: "pc" | "ps5" | "race";
  stations: { id: string; label: string }[];
  /** Seats in two zones: both names, joined with " + ". */
  zone: { ar: string; en: string };
  /** Null when the seats are on both floors. */
  floor: number | null;
  /** All times are ISO texts in UTC. */
  startsAt: string;
  endsAt: string;
  controllers: number | null;
  /** The PC login of this booking. Null until staff said yes, and when none was asked for. */
  login: { state: "preparing" | "ready" | "at_counter"; username: string } | null;
  /**
   * Until when staff can answer. In the past while we look in ggLeap a last time. Null once they have
   * said yes, also while it is still `waiting` for ggLeap, and when it is no longer open.
   */
  expiresAt: string | null;
  /**
   * Whether the customer can cancel it now. `closed`: it is over, refused, cancelled, they have
   * arrived, and so on. `until` is the last moment, once staff said yes. Null for a waiting request,
   * which can be withdrawn at any time, and when it is `closed`.
   */
  cancel: { state: "open" | "too_late" | "closed"; until: string | null };
  /**
   * How many minutes after the start the seats are kept for somebody who is late. Null unless it is
   * confirmed, nobody has come yet, and that time is not over.
   */
  lateMinutes: number | null;
  /** When this was read. */
  asOf: string;
};

export type CustomerRequestAnswer =
  | { status: "ready"; request: CustomerRequest }
  /** No such booking, or somebody else's: the caller can't tell which. */
  | { status: "not_found" }
  /** Nobody is signed in, and this browser did not send it. Says nothing about the id. */
  | { status: "signed_out" }
  | { status: "unavailable" };

const states: Record<(typeof bookingStatuses)[number], CustomerRequestState> = {
  requested: "waiting",
  // Staff said yes, but ggLeap has not taken it yet and still can refuse it.
  pending_sync: "waiting",
  confirmed: "confirmed",
  checked_in: "confirmed",
  completed: "over",
  no_show: "no_show",
  refused: "refused",
  expired: "expired",
  cancelled: "cancelled",
  failed: "failed",
};

/** The customer hears only what to do: wait, sign in, or ask at the counter. */
function loginFor(login: OwnBooking["login"]): CustomerRequest["login"] {
  if (!login || login.state === "waiting") return null;
  const { username, state } = login;
  const isKnown = state === "preparing" || state === "ready";
  return { username, state: isKnown ? state : "at_counter" };
}

const stationRows = z.array(z.object({ id: z.string(), label: z.string(), zone_id: z.string() }));
const zoneRows = z.array(
  z.object({ id: z.string(), name_ar: z.string(), name_en: z.string(), floor: z.int() }),
);

/** The names of all seats, once for each reading, however many bookings it is for. */
export async function readPlaces(signal: AbortSignal) {
  const client = await userClient(signal);
  const [stationsFound, zonesFound] = await Promise.all([
    client.from("stations").select("id, label, zone_id").throwOnError(),
    client.from("zones").select("id, name_ar, name_en, floor").throwOnError(),
  ]);
  return {
    stations: stationRows.parse(stationsFound.data),
    zoneById: new Map(zoneRows.parse(zonesFound.data).map((zone) => [zone.id, zone])),
  };
}

export function toCustomerRequest(
  booking: OwnBooking,
  places: Awaited<ReturnType<typeof readPlaces>>,
  asOf: string,
): CustomerRequest {
  const stations = places.stations
    .filter((station) => booking.station_ids.includes(station.id))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const zones = [...new Set(stations.map(({ zone_id }) => zone_id))].flatMap(
    (zoneId) => places.zoneById.get(zoneId) ?? [],
  );
  const [first] = zones;
  if (!first) throw new Error("The booking has no station");
  return {
    id: booking.id,
    code: booking.code,
    state: states[booking.status],
    refusalReason: booking.refusal_reason,
    device: booking.device,
    stations: stations.map(({ id: stationId, label }) => ({ id: stationId, label })),
    zone: {
      ar: zones.map(({ name_ar }) => name_ar).join(" + "),
      en: zones.map(({ name_en }) => name_en).join(" + "),
    },
    floor: zones.every(({ floor }) => floor === first.floor) ? first.floor : null,
    startsAt: booking.starts_at,
    endsAt: booking.ends_at,
    controllers: booking.controllers,
    login: loginFor(booking.login),
    expiresAt: booking.status === "requested" ? booking.request_expires_at : null,
    cancel: booking.cancel,
    lateMinutes: booking.late_minutes,
    asOf,
  };
}

async function read(
  id: string,
  viewer: Viewer,
  signal: AbortSignal,
): Promise<CustomerRequest | null> {
  // Before the reading, so that nothing here is older than it says.
  const asOf = new Date().toISOString();
  const [booking, places] = await Promise.all([
    readOwnBooking(viewer, { id }, signal),
    readPlaces(signal),
  ]);
  return booking && toCustomerRequest(booking, places, asOf);
}

/** No booking has it. An unknown code reads with it, so that it takes what somebody else's takes. */
const noBooking = "00000000-0000-0000-0000-000000000000";

/** Which booking a code names, whosever it is. Throws when the address has looked too often. */
async function idOfCode(code: string, signal: AbortSignal): Promise<string> {
  const ip = otpClientAddress(await headers());
  if (!ip) throw new Error("The host did not say who is calling");
  if (!(await countCodeLookup(ip, signal))) throw new Error("Too many lookups by code");
  return (await findIdByCode(code, signal)) ?? noBooking;
}

/**
 * How a request stands, by its id or its code, for the account it was made with, or the browser that
 * made it without one. It never throws. Nobody else learns that there is one, so whoever is not
 * signed in gets `signed_out` for every other text, also for one that names nothing.
 */
export async function customerRequest(idOrCode: string): Promise<CustomerRequestAnswer> {
  // A page being prerendered stops here: this is never part of the build.
  await connection();
  try {
    const [user, browser] = await Promise.all([currentUser(), thisBrowser()]);
    const nothing = { status: user ? "not_found" : "signed_out" } as const;
    const bookingId = z.uuid().safeParse(idOrCode);
    const code = bookingCode.safeParse(idOrCode);
    if (!bookingId.success && !code.success) return nothing;
    const viewer = { userId: user?.id ?? null, browser: browser?.mark ?? null };
    const request = await withDeadline(5000, async (signal) => {
      const id = code.success ? await idOfCode(code.data, signal) : (bookingId.data ?? noBooking);
      return read(id, viewer, signal);
    });
    return request ? { status: "ready", request } : nothing;
  } catch (error) {
    // Never the message: Postgres can repeat a name or a phone in it.
    console.error("Request not read:", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}
