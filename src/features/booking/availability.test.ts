import { describe, expect, it } from "vitest";
import { stations } from "@/features/map/geometry";
import type { MapSnapshot } from "@/features/map/snapshot";
import { isNothingFree, stationStates } from "./availability";

const now = new Date("2026-11-19T18:00:00.000Z");
/** A moment, counted in minutes from now. */
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const iso = (minutes: number) => at(minutes).toISOString();

const quiet: MapSnapshot = {
  readAt: iso(0),
  liveAt: iso(0),
  live: {},
  busy: [],
  closedStations: [],
  prices: {
    "pc-regular": { ils: 8, unit: "person-hour" },
    "pc-vip-1": { ils: 12, unit: "person-hour" },
    "pc-vip-2": { ils: 12, unit: "person-hour" },
    "ps5-regular": { ils: 10, unit: "person-hour" },
    "ps5-vip-1": { ils: 15, unit: "person-hour" },
    "ps5-vip-2": { ils: 15, unit: "person-hour" },
    racing: { ils: 10, unit: "seat-half-hour" },
  },
  rules: {
    minMinutes: 60,
    maxMinutes: 360,
    stepMinutes: 60,
    raceMinMinutes: 30,
    raceMaxMinutes: 180,
    raceStepMinutes: 30,
    horizonDays: 7,
    leadMinutes: 10,
    walkinBufferMinutes: 60,
    maxStations: 10,
    bookingEnabled: true,
  },
  schedule: { hours: [], closures: [], utcOffsetMinutes: null },
};

/** PC 01 for a window that starts in `start` minutes and ends in `end`. */
function pc01(changes: Partial<MapSnapshot>, start = 30, end = 150) {
  const window = { start: at(start), end: at(end) };
  return stationStates({ ...quiet, ...changes }, window, now)["pc-01"];
}

const busy = (from: number, to: number, stationId: "pc-01" | "pc-02" = "pc-01") => ({
  id: crypto.randomUUID(),
  stationId,
  from: iso(from),
  to: iso(to),
});
const booked = (from: number, to: number) => ({ kind: "booked", from: iso(from), to: iso(to) });
const playing = (busyUntil: string | null = null) => ({
  live: { "pc-01": { state: "playing" as const, busyUntil } },
});
const free = { kind: "free" };
const closed = { kind: "booked", from: null, to: null };

it("says something about each station drawn on the map", () => {
  const states = stationStates(quiet, { start: at(30), end: at(90) }, now);
  expect(Object.keys(states)).toEqual(stations.map(({ id }) => id));
  expect(new Set(Object.values(states).map(({ kind }) => kind))).toEqual(new Set(["free"]));
});

describe("booked", () => {
  it.each([
    ["covers the window", 0, 300],
    ["is the window", 30, 150],
    ["lies inside it", 60, 90],
    ["runs into its start", 0, 31],
    ["begins just before its end", 149, 300],
  ])("a range that %s", (_case, from, to) => {
    expect(pc01({ busy: [busy(from, to)] })).toEqual(booked(from, to));
  });

  it.each([
    ["ends as the window starts", -30, 30],
    ["starts as the window ends", 150, 210],
    ["is long over", -120, -60],
  ])("not by a range that %s", (_case, from, to) => {
    expect(pc01({ busy: [busy(from, to)] })).toEqual(free);
  });

  it("shows the range that begins first when several are in the window", () => {
    const [first, second, before] = [busy(40, 60), busy(60, 120), busy(-60, 30)];
    expect(pc01({ busy: [before, first, second] })).toEqual(booked(40, 60));
    expect(pc01({ busy: [second, first, before] })).toEqual(booked(40, 60));
  });

  it("is about that station only", () => {
    expect(pc01({ busy: [busy(30, 150, "pc-02")] })).toEqual(free);
  });

  it("without times when the station is closed or offline, whatever else is known", () => {
    const range = { busy: [busy(30, 150)] };
    expect(pc01({ closedStations: ["pc-01"] })).toEqual(closed);
    expect(pc01({ ...range, ...playing(), closedStations: ["pc-01"] })).toEqual(closed);
    const offline = { live: { "pc-01": { state: "offline" as const, busyUntil: null } } };
    expect(pc01(offline)).toEqual(closed);
    expect(pc01({ ...range, ...offline })).toEqual(closed);
    // Also days ahead, unlike a station in use.
    expect(pc01(offline, 4000, 4060)).toEqual(closed);
  });

  it("wins over playing", () => {
    expect(pc01({ ...playing(), busy: [busy(30, 150)] })).toEqual(booked(30, 150));
  });
});

describe("playing", () => {
  it("when the window starts within the walk-in buffer, its last minute included", () => {
    expect(pc01(playing(), 30, 90)).toEqual({ kind: "playing", until: null });
    expect(pc01(playing(), 60, 120)).toEqual({ kind: "playing", until: null });
    expect(pc01(playing(), 61, 121)).toEqual(free);
  });

  it("follows the owner's buffer", () => {
    const rules = { ...quiet.rules, walkinBufferMinutes: 0 };
    expect(pc01({ ...playing(), rules }, 0, 60)).toEqual({ kind: "playing", until: null });
    expect(pc01({ ...playing(), rules }, 1, 61)).toEqual(free);
  });

  it("until a known end, and free for a window from that moment on", () => {
    expect(pc01(playing(iso(31)))).toEqual({ kind: "playing", until: iso(31) });
    expect(pc01(playing(iso(30)))).toEqual(free);
    expect(pc01(playing(iso(10)))).toEqual(free);
  });

  it("not because someone booked the time before or after", () => {
    expect(pc01({ ...playing(), busy: [busy(-60, 30)] })).toEqual({ kind: "playing", until: null });
  });
});

it("a station that ggLeap calls free is free", () => {
  expect(pc01({ live: { "pc-01": { state: "free", busyUntil: null } } })).toEqual(free);
});

describe("a window over midnight", () => {
  // `now` is 20:00 in Bethlehem: 23:00 is 180 minutes on, and 01:00 is 300.
  it("is booked by a range on either side of midnight, and not by one that only touches it", () => {
    expect(pc01({ busy: [busy(150, 210)] }, 180, 300)).toEqual(booked(150, 210));
    expect(pc01({ busy: [busy(270, 330)] }, 180, 300)).toEqual(booked(270, 330));
    expect(pc01({ busy: [busy(120, 180), busy(300, 360)] }, 180, 300)).toEqual(free);
  });
});

describe("the racing seat's half hours", () => {
  const seat = (from: number, to: number) =>
    stationStates(
      { ...quiet, busy: [{ ...busy(from, to), stationId: "race-1" }] },
      { start: at(90), end: at(120) },
      now,
    )["race-1"].kind;

  it("are booked by an overlap of them and free beside them", () => {
    expect(seat(90, 120)).toBe("booked");
    expect(seat(60, 90)).toBe("free");
    expect(seat(120, 150)).toBe("free");
  });
});

describe("nothing free", () => {
  const states = stationStates(
    { ...quiet, busy: [{ ...busy(30, 90), stationId: "race-1" }] },
    { start: at(30), end: at(90) },
    now,
  );

  it("is when no station of the lit zones is free", () => {
    expect(isNothingFree(states, { device: "race", tier: null })).toBe(true);
    expect(isNothingFree(states, { device: "pc", tier: null })).toBe(false);
    // R1 is a regular seat, and the other regular ones are free.
    expect(isNothingFree(states, { device: null, tier: "regular" })).toBe(false);
  });

  it("is not said while no zone is lit", () => {
    expect(isNothingFree(states, { device: null, tier: null })).toBe(false);
  });
});
