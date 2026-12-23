import { z } from "zod";
import type { BookingRules } from "@/features/booking/rules";
import type { Day, Schedule } from "@/lib/time";
import { stations, zones, type StationId, type ZoneId } from "./geometry";

/** Everything the map needs, as of one moment. All times are ISO texts in UTC. */
export type MapSnapshot = {
  /** When the database was read, by its own clock. */
  readAt: string;
  /** The last sync in which ggLeap told us about the PCs and the consoles. */
  liveAt: string | null;
  /** A station that was never synced has no entry. */
  live: Partial<
    Record<StationId, { state: "free" | "playing" | "offline"; busyUntil: string | null }>
  >;
  /** What has not ended yet, the earliest first. */
  busy: { id: string; stationId: StationId; from: string; to: string }[];
  /** Inactive, or not linked to a ggLeap device. */
  closedStations: StationId[];
  /** The price per person per hour. */
  hourlyIls: Record<ZoneId, number>;
  rules: BookingRules;
  schedule: Schedule;
};

/** An answer of /api/map/state can be this old when it arrives. `readAt` says how old it is. */
export const snapshotMaxAgeSeconds = 5;

const idsOf = <Id extends string>(list: readonly { id: Id }[]) =>
  z.enum(Object.fromEntries(list.map(({ id }) => [id, id])) as { [Key in Id]: Key });

export const stationId = idsOf<StationId>(stations);
const zoneId = idsOf<ZoneId>(zones);

/** Postgres writes "+00:00" and microseconds. All ours look alike, so they can be compared as text. */
export const isoTime = z.iso
  .datetime({ offset: true })
  .transform((time) => new Date(time).toISOString());

export const liveState = z.object({
  state: z.enum(["free", "playing", "offline"]),
  busyUntil: isoTime.nullable(),
});

export const busyRange = z.object({
  id: z.uuid(),
  stationId,
  from: isoTime,
  to: isoTime,
});

const count = z.int().nonnegative();

export const mapSnapshot = z.object({
  readAt: isoTime,
  liveAt: isoTime.nullable(),
  live: z.partialRecord(stationId, liveState),
  busy: z.array(busyRange),
  closedStations: z.array(stationId),
  hourlyIls: z.record(zoneId, z.number().nonnegative()),
  rules: z.object({
    minMinutes: count,
    maxMinutes: count,
    stepMinutes: count,
    horizonDays: count,
    leadMinutes: count,
    walkinBufferMinutes: count,
    maxStations: count,
    bookingEnabled: z.boolean(),
  }),
  schedule: z.object({
    hours: z.array(
      z.object({
        weekday: z.int(),
        opens: z.string(),
        closes: z.string(),
        closed: z.boolean(),
      }),
    ),
    closures: z.array(z.iso.date().transform((date) => date as Day)),
    utcOffsetMinutes: z.int().nullable(),
  }),
}) satisfies z.ZodType<MapSnapshot>;
