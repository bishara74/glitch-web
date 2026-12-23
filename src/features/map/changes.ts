import { z } from "zod";
import type { StationId } from "./geometry";
import { busyRange, isoTime, liveState, stationId, type MapSnapshot } from "./snapshot";

/** The tables an open map listens to, on one channel and without a filter. Nothing else is sent. */
export const mapTables = ["station_live", "station_busy"] as const;

type Live = NonNullable<MapSnapshot["live"][StationId]>;
type Busy = MapSnapshot["busy"][number];

/**
 * One change of the map. `at` is the database's clock, like `readAt` of a snapshot. `live` or `busy`
 * is the whole new entry, or null when it is gone.
 */
export type MapChange =
  | { table: "station_live"; at: string; stationId: StationId; live: Live | null }
  | { table: "station_busy"; at: string; id: string; busy: Busy | null };

const written = z.enum(["INSERT", "UPDATE"]);
const deleted = z.literal("DELETE");

const liveWritten = z
  .object({
    table: z.literal("station_live"),
    eventType: written,
    commit_timestamp: isoTime,
    new: z.object({
      station_id: stationId,
      state: liveState.shape.state,
      busy_until: isoTime.nullable(),
    }),
  })
  .transform(({ table, commit_timestamp: at, new: row }) => ({
    table,
    at,
    stationId: row.station_id,
    live: { state: row.state, busyUntil: row.busy_until },
  }));

// Of a deleted row, Realtime sends the primary key only.
const liveDeleted = z
  .object({
    table: z.literal("station_live"),
    eventType: deleted,
    commit_timestamp: isoTime,
    old: z.object({ station_id: stationId }),
  })
  .transform(({ table, commit_timestamp: at, old }) => ({
    table,
    at,
    stationId: old.station_id,
    live: null,
  }));

const busyWritten = z
  .object({
    table: z.literal("station_busy"),
    eventType: written,
    commit_timestamp: isoTime,
    new: z.object({
      id: busyRange.shape.id,
      station_id: stationId,
      starts_at: isoTime,
      ends_at: isoTime,
    }),
  })
  .transform(({ table, commit_timestamp: at, new: row }) => ({
    table,
    at,
    id: row.id,
    busy: { id: row.id, stationId: row.station_id, from: row.starts_at, to: row.ends_at },
  }));

const busyDeleted = z
  .object({
    table: z.literal("station_busy"),
    eventType: deleted,
    commit_timestamp: isoTime,
    old: z.object({ id: busyRange.shape.id }),
  })
  .transform(({ table, commit_timestamp: at, old }) => ({ table, at, id: old.id, busy: null }));

/** Reads the payload that supabase-js gives to a `postgres_changes` listener. */
export const mapChange = z.union([
  liveWritten,
  liveDeleted,
  busyWritten,
  busyDeleted,
]) satisfies z.ZodType<MapChange>;
