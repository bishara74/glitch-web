import { describe, expect, it } from "vitest";
import { mapChange } from "./changes";

const id = "6f0c1f6e-3f0a-4b57-9d0c-0d9d4f0f7a11";
/** As supabase-js hands it to a listener. */
const payload = (table: string, eventType: string, row: object, old: object = {}) => ({
  schema: "public",
  table,
  commit_timestamp: "2026-11-19T18:00:00.123456+00:00",
  eventType,
  new: row,
  old,
  errors: null,
});
const at = "2026-11-19T18:00:00.123Z";
const from = "2026-11-19T20:00:00.000Z";
const to = "2026-11-19T22:00:00.000Z";

describe("a change of station_live", () => {
  const row = { station_id: "pc-07", state: "playing", busy_until: "2026-11-19T20:00:00+00:00" };
  const live = { state: "playing", busyUntil: from };

  it.each(["INSERT", "UPDATE"])("%s carries the new state", (event) => {
    const change = mapChange.parse(payload("station_live", event, { ...row, updated_at: at }));
    expect(change).toEqual({ table: "station_live", at, stationId: "pc-07", live });
  });

  it("DELETE says which station has no state any more", () => {
    const change = mapChange.parse(payload("station_live", "DELETE", {}, { station_id: "pc-07" }));
    expect(change).toEqual({ table: "station_live", at, stationId: "pc-07", live: null });
  });

  it("carries R1's live state before it is drawn on the map", () => {
    const change = mapChange.parse(
      payload("station_live", "INSERT", { ...row, station_id: "race-1" }),
    );
    expect(change).toEqual({ table: "station_live", at, stationId: "race-1", live });
  });
});

describe("a change of station_busy", () => {
  const row = { id, station_id: "ps-1", kind: "held", starts_at: from, ends_at: to };

  it.each(["INSERT", "UPDATE"])("%s carries the range as a snapshot has it", (event) => {
    const change = mapChange.parse(payload("station_busy", event, row));
    const busy = { id, stationId: "ps-1", from, to };
    expect(change).toEqual({ table: "station_busy", at, id, busy });
  });

  it("DELETE says which range is gone", () => {
    const change = mapChange.parse(payload("station_busy", "DELETE", {}, { id }));
    expect(change).toEqual({ table: "station_busy", at, id, busy: null });
  });

  it("carries R1's booked range", () => {
    const change = mapChange.parse(
      payload("station_busy", "INSERT", { ...row, station_id: "race-1" }),
    );
    expect(change).toEqual({
      table: "station_busy",
      at,
      id,
      busy: { id, stationId: "race-1", from, to },
    });
  });
});

it.each([
  ["another table", payload("zones", "INSERT", { id: "pc-regular" })],
  ["an unknown station", payload("station_live", "DELETE", {}, { station_id: "pc-99" })],
  ["a row that Realtime cut short", payload("station_busy", "INSERT", {})],
])("refuses %s", (_case, bad) => {
  expect(mapChange.safeParse(bad).success).toBe(false);
});
