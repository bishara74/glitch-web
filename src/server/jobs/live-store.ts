import "server-only";
import { z } from "zod";
import type { Day } from "@/lib/time";
import { adminClient } from "@/server/db/admin";
import type { ConsoleRow, MachineRow } from "./live-state";

/** What went wrong with single bookings, by their codes. */
export const problemList = z.array(z.string());

/** The row of `live_sync_context`. */
export const liveContext = z
  .object({
    sync_enabled: z.boolean(),
    utc_offset_minutes: z.int().nullable(),
    hours: z.array(
      z.object({
        weekday: z.int(),
        opens: z.string(),
        closes: z.string(),
        closed: z.boolean(),
      }),
    ),
    closures: z.array(z.iso.date().transform((date) => date as Day)),
    live_at: z.coerce.date().nullable(),
  })
  .transform(({ sync_enabled, utc_offset_minutes, hours, closures, live_at }) => ({
    syncEnabled: sync_enabled,
    /** Its closures are those of the days around the moment that was asked for. */
    schedule: { hours, closures, utcOffsetMinutes: utc_offset_minutes },
    /** The last sync in which ggLeap told us about both kinds. */
    liveAt: live_at,
  }));
export type LiveContext = z.output<typeof liveContext>;

export type LiveStore = {
  read(at: Date, signal: AbortSignal): Promise<LiveContext>;
  /** `null` for a kind that ggLeap did not tell us about: its stations stay as they are. */
  save(
    at: Date,
    devices: { machines: MachineRow[] | null; consoles: ConsoleRow[] | null },
    signal: AbortSignal,
  ): Promise<void>;
  /** Checks in whoever sat down, as far as `save` has seen it. Answers with what went wrong. */
  checkIn(at: Date, signal: AbortSignal): Promise<string[]>;
};

/** The store over the Data API, through the functions of 0004_live.sql and 0015_visits.sql. */
export const databaseLiveStore: LiveStore = {
  async read(at, signal) {
    const { data } = await adminClient()
      .rpc("live_sync_context", { p_at: at.toISOString() })
      .abortSignal(signal)
      .single()
      .throwOnError();
    return liveContext.parse(data);
  },
  async save(at, { machines, consoles }, signal) {
    await adminClient()
      .rpc("save_live_sync", {
        p_at: at.toISOString(),
        p_machines: machines,
        p_consoles: consoles,
      })
      .abortSignal(signal)
      .throwOnError();
  },
  async checkIn(at, signal) {
    const { data } = await adminClient(signal)
      .rpc("check_in_arrivals", { p_at: at.toISOString() })
      .throwOnError();
    return problemList.parse(data);
  },
};
