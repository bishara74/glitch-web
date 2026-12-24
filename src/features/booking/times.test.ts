// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { StationId } from "@/features/map/geometry";
import type { MapSnapshot } from "@/features/map/snapshot";
import { clockTime, type Day } from "@/lib/time";
import { judged, lengthAt, longestFree, startChoices, type Question } from "./times";

const day: Day = "2026-11-19";
/** A moment of that evening in Bethlehem; "25:00" is one in the morning after it. */
const at = (clock: string) => {
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  return new Date(Date.parse(`${day}T00:00:00+02:00`) + (hours * 60 + minutes) * 60_000);
};

const busy = (stationId: StationId, from: string, to: string) => ({
  id: `${stationId} ${from}`,
  stationId,
  from: at(from).toISOString(),
  to: at(to).toISOString(),
});

function snapshot(ranges: MapSnapshot["busy"] = []): MapSnapshot {
  return {
    readAt: at("15:30").toISOString(),
    liveAt: null,
    live: {},
    busy: ranges,
    closedStations: [],
    prices: {} as MapSnapshot["prices"],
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
    schedule: {
      hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        opens: "12:00",
        closes: "02:00",
        closed: false,
      })),
      closures: [],
      utcOffsetMinutes: null,
    },
  };
}

function question(
  picks: StationId[],
  ranges: MapSnapshot["busy"] = [],
  { device = "pc", now = "15:30" }: { device?: Question["device"]; now?: string } = {},
): Question {
  const snap = snapshot(ranges);
  const filter = { device, tier: null };
  return { snapshot: snap, now: at(now), day, device, stations: judged(picks, filter) };
}

const off = (asked: Question, length: number) =>
  startChoices(asked, length)
    .filter(({ isOff }) => isOff)
    .map(({ start }) => clockTime(start));

describe("start times", () => {
  it("strikes the past", () => {
    expect(off(question(["pc-01"], [], { now: "15:30" }), 60)).toEqual([
      "12:00",
      "13:00",
      "14:00",
      "15:00",
    ]);
  });

  it("strikes a start whose length reaches into a picked station's booking", () => {
    const asked = question(["pc-01", "pc-02"], [busy("pc-02", "19:00", "20:00")], { now: "11:00" });
    expect(off(asked, 120)).toEqual(["18:00", "19:00"]);
    // A range that only touches the booking does not count.
    expect(off(asked, 60)).toEqual(["19:00"]);
  });

  it("with nothing picked strikes a time only when every lit station is taken", () => {
    const one = [busy("race-1", "18:30", "19:30")];
    expect(off(question([], one, { device: "race", now: "11:00" }), 30)).toEqual([
      "18:30",
      "19:00",
    ]);
    expect(off(question([], [busy("pc-01", "18:00", "19:00")], { now: "11:00" }), 60)).toEqual([]);
  });

  it("runs past midnight and judges a late start for what fits before closing", () => {
    const choices = startChoices(question(["pc-01"], [], { now: "11:00" }), 120);
    expect(choices.map(({ start }) => clockTime(start)).slice(-3)).toEqual([
      "23:00",
      "00:00",
      "01:00",
    ]);
    expect(choices.every(({ isOff }) => !isOff)).toBe(true);
    expect(lengthAt(question(["pc-01"]), at("25:00"), 120)).toBe(60);
  });

  it("gives the racing seat half hours", () => {
    const choices = startChoices(question(["race-1"], [], { device: "race", now: "11:00" }), 30);
    expect(choices.slice(0, 2).map(({ start }) => clockTime(start))).toEqual(["12:00", "12:30"]);
  });
});

describe("where the longer button stops", () => {
  it("at the longest booking", () => {
    expect(longestFree(question(["pc-01"]), at("18:00"))).toBe(360);
    expect(longestFree(question(["race-1"], [], { device: "race" }), at("18:00"))).toBe(180);
  });

  it("at closing time, after midnight", () => {
    expect(longestFree(question(["pc-01"]), at("23:00"))).toBe(180);
  });

  it("at the next booking of any picked station", () => {
    const ranges = [busy("pc-02", "22:00", "23:00")];
    expect(longestFree(question(["pc-01", "pc-02"], ranges), at("20:00"))).toBe(120);
    expect(longestFree(question(["pc-01"], ranges), at("20:00"))).toBe(360);
  });

  it("is nothing when the start itself is taken", () => {
    const ranges = [busy("pc-01", "20:00", "21:00")];
    expect(longestFree(question(["pc-01"], ranges), at("20:00"))).toBe(0);
  });
});
