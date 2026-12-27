import "server-only";
import { connection } from "next/server";
import { z } from "zod";
import { requestRefusals, type RequestRefusal } from "@/features/admin/decision-result";
import { withDeadline } from "@/server/db/deadline";
import { currentUser, userClient } from "@/server/db/server";
import { bookingStatuses } from "./answers";

/** How a request stands, in the customer's words. Only `confirmed` means that the seats are theirs. */
export type CustomerRequestState =
  "waiting" | "confirmed" | "refused" | "expired" | "cancelled" | "failed" | "over";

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
  /** When this was read. */
  asOf: string;
};

export type CustomerRequestAnswer =
  | { status: "ready"; request: CustomerRequest }
  /** No such booking, or somebody else's: the caller can't tell which. */
  | { status: "not_found" }
  | { status: "signed_out" }
  | { status: "unavailable" };

const states: Record<(typeof bookingStatuses)[number], CustomerRequestState> = {
  requested: "waiting",
  // Staff said yes, but ggLeap has not taken it yet and still can refuse it.
  pending_sync: "waiting",
  confirmed: "confirmed",
  checked_in: "confirmed",
  completed: "over",
  no_show: "over",
  refused: "refused",
  expired: "expired",
  cancelled: "cancelled",
  failed: "failed",
};

const time = z.iso.datetime({ offset: true }).transform((text) => new Date(text).toISOString());
const bookingRow = z.object({
  id: z.uuid(),
  code: z.string(),
  status: z.enum(bookingStatuses),
  refusal_reason: z.enum(requestRefusals).nullable(),
  device: z.enum(["pc", "ps5", "race"]),
  station_ids: z.array(z.string()).min(1),
  starts_at: time,
  ends_at: time,
  controllers: z.int().nullable(),
  request_expires_at: time.nullable(),
});
const stationRows = z.array(z.object({ id: z.string(), label: z.string(), zone_id: z.string() }));
const zoneRows = z.array(
  z.object({ id: z.string(), name_ar: z.string(), name_en: z.string(), floor: z.int() }),
);

async function read(
  id: string,
  userId: string,
  signal: AbortSignal,
): Promise<CustomerRequest | null> {
  // Before the reading, so that nothing here is older than it says.
  const asOf = new Date().toISOString();
  const client = await userClient(signal);
  const [found, stationsFound, zonesFound] = await Promise.all([
    client
      .from("bookings")
      .select(
        "id, code, status, refusal_reason, device, station_ids, starts_at, ends_at, controllers, request_expires_at",
      )
      .eq("id", id)
      // Staff may read every booking, so the access rules alone are not enough.
      .eq("profile_id", userId)
      .maybeSingle()
      .throwOnError(),
    client.from("stations").select("id, label, zone_id").throwOnError(),
    client.from("zones").select("id, name_ar, name_en, floor").throwOnError(),
  ]);
  if (!found.data) return null;
  const booking = bookingRow.parse(found.data);
  const zoneById = new Map(zoneRows.parse(zonesFound.data).map((zone) => [zone.id, zone]));
  const stations = stationRows
    .parse(stationsFound.data)
    .filter((station) => booking.station_ids.includes(station.id))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const zones = [...new Set(stations.map(({ zone_id }) => zone_id))].flatMap(
    (zoneId) => zoneById.get(zoneId) ?? [],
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
    login: null,
    expiresAt: booking.status === "requested" ? booking.request_expires_at : null,
    asOf,
  };
}

/** How the signed-in customer's own request stands. It never throws. */
export async function customerRequest(id: string): Promise<CustomerRequestAnswer> {
  // A page being prerendered stops here: this is never part of the build.
  await connection();
  try {
    const user = await currentUser();
    if (!user) return { status: "signed_out" };
    const bookingId = z.uuid().safeParse(id);
    if (!bookingId.success) return { status: "not_found" };
    const request = await withDeadline(5000, (signal) => read(bookingId.data, user.id, signal));
    return request ? { status: "ready", request } : { status: "not_found" };
  } catch (error) {
    // Never the message: Postgres can repeat a name or a phone in it.
    console.error("Request not read:", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}
