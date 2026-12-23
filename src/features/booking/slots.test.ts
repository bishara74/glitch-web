// @vitest-environment node
import { describe, expect, it } from "vitest";
import { clockTime, type Day, type OpeningHours, type Schedule } from "@/lib/time";
import { rulesFor, type BookingRules } from "./rules";
import { bookableDays, defaultWindow, longestFrom, startTimes, type SlotContext } from "./slots";

const at = (utc: string) => new Date(utc);

interface Changes {
  rules?: Partial<BookingRules>;
  schedule?: Partial<Schedule>;
  hours?: Partial<OpeningHours>;
}

/** The seeded rules, open every day from 12:00 to 02:00, unless a test says otherwise. */
function context(now: string, { rules, schedule, hours }: Changes = {}): SlotContext {
  return {
    now: at(now),
    schedule: {
      hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        opens: "12:00:00",
        closes: "02:00:00",
        closed: false,
        ...hours,
      })),
      closures: [],
      utcOffsetMinutes: null,
      ...schedule,
    },
    rules: {
      minMinutes: 60,
      maxMinutes: 360,
      stepMinutes: 60,
      horizonDays: 7,
      leadMinutes: 10,
      walkinBufferMinutes: 60,
      maxStations: 10,
      bookingEnabled: true,
      ...rules,
    },
  };
}

const clocks = (day: Day, slots: SlotContext) =>
  startTimes(day, slots).map(({ start }) => clockTime(start, slots.schedule));
const firstOpen = (day: Day, slots: SlotContext) =>
  startTimes(day, slots).find(({ open }) => open)?.start;

const evening = [
  ...["12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"],
  ...["19:00", "20:00", "21:00", "22:00", "23:00", "00:00", "01:00"],
];

// Thursday 19 November 2026, 09:00 in Bethlehem (UTC+2).
const morning = "2026-11-19T07:00:00Z";

describe("device booking rules", () => {
  const day = "2026-11-19";
  const base = context(morning);
  const rules = { ...base.rules, raceMinMinutes: 30, raceMaxMinutes: 180, raceStepMinutes: 30 };
  const race = { ...base, rules: rulesFor(rules, "race") };

  it("offers racing starts every half hour and lengths from 30 to 180 minutes", () => {
    expect(clocks(day, race).filter((time) => time >= "18:00" && time <= "19:00")).toEqual([
      "18:00",
      "18:30",
      "19:00",
    ]);
    expect(clocks(day, race).at(-1)).toBe("01:30");
    const maximum = longestFrom(at("2026-11-19T16:00:00Z"), day, race);
    const lengths = Array.from(
      { length: (maximum - race.rules.minMinutes) / race.rules.stepMinutes + 1 },
      (_, n) => race.rules.minMinutes + n * race.rules.stepMinutes,
    );
    expect(lengths).toEqual([30, 60, 90, 120, 150, 180]);
    expect(longestFrom(at("2026-11-19T23:30:00Z"), day, race)).toBe(30);
  });

  it("keeps PC and PS5 rules unchanged", () => {
    for (const device of ["pc", "ps5"] as const) {
      const ordinary = { ...base, rules: rulesFor(rules, device) };
      expect(ordinary.rules).toBe(rules);
      expect(clocks(day, ordinary)).toEqual(evening);
      expect(longestFrom(at("2026-11-19T16:00:00Z"), day, ordinary)).toBe(360);
    }
  });

  it("uses the owner's edited racing durations without changing the base rules", () => {
    const edited = { ...rules, raceMinMinutes: 60, raceMaxMinutes: 120, raceStepMinutes: 60 };
    expect(rulesFor(edited, "race")).toMatchObject({
      minMinutes: 60,
      maxMinutes: 120,
      stepMinutes: 60,
    });
    expect(rulesFor(edited, "pc")).toMatchObject({
      minMinutes: 60,
      maxMinutes: 360,
      stepMinutes: 60,
    });
  });
});

describe("the days", () => {
  const week = ["19", "20", "21", "22", "23", "24", "25"].map((day) => `2026-11-${day}`);

  it("are today and the six after it", () => {
    expect(bookableDays(context(morning))).toEqual(week);
  });

  it("still start with the evening before at 01:00, and move on at closing", () => {
    expect(bookableDays(context("2026-11-19T23:00:00Z"))).toEqual(week);
    expect(bookableDays(context("2026-11-20T00:00:00Z"))[0]).toBe("2026-11-20");
  });

  it("keep a closed day in its place, without start times", () => {
    const slots = context(morning, { schedule: { closures: ["2026-11-21"] } });
    expect(bookableDays(slots)).toEqual(week);
    expect(startTimes("2026-11-21", slots)).toEqual([]);
  });

  it("start with the day that the offset override says it is", () => {
    // 01:30 by the time zone data, but 02:30 and closed by the override.
    const slots = context("2026-11-19T23:30:00Z", { schedule: { utcOffsetMinutes: 180 } });
    expect(bookableDays(slots)[0]).toBe("2026-11-20");
  });

  it("cross a clock change without losing or repeating one", () => {
    expect(bookableDays(context("2026-10-22T10:00:00Z")).slice(0, 4)).toEqual([
      ...["2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"],
    ]);
  });
});

describe("the start times", () => {
  it("put 00:00 and 01:00 after 23:00, on the next date", () => {
    const starts = startTimes("2026-11-19", context(morning));
    expect(clocks("2026-11-19", context(morning))).toEqual(evening);
    expect(starts.at(-1)?.start).toEqual(at("2026-11-19T23:00:00Z"));
    expect(starts.every(({ open }) => open)).toBe(true);
  });

  it("stop where the shortest booking still ends by closing", () => {
    const untilMidnight = context(morning, { hours: { closes: "00:00" } });
    expect(clocks("2026-11-19", untilMidnight).at(-1)).toBe("23:00");
    const twoHours = context(morning, { rules: { minMinutes: 120 } });
    expect(clocks("2026-11-19", twoHours).at(-1)).toBe("00:00");
    const halfPast = context(morning, { hours: { closes: "01:30" } });
    expect(clocks("2026-11-19", halfPast).at(-1)).toBe("00:00");
  });

  it("follow the step from the moment of opening", () => {
    const halfHours = context(morning, {
      rules: { stepMinutes: 30 },
      hours: { opens: "10:30", closes: "13:00" },
    });
    expect(clocks("2026-11-19", halfHours)).toEqual(["10:30", "11:00", "11:30", "12:00"]);
  });

  it("can be picked up to exactly the lead time before", () => {
    // 20:00 in Bethlehem is 18:00 UTC.
    expect(firstOpen("2026-11-19", context("2026-11-19T17:50:00.000Z"))).toEqual(
      at("2026-11-19T18:00:00Z"),
    );
    expect(firstOpen("2026-11-19", context("2026-11-19T17:50:00.001Z"))).toEqual(
      at("2026-11-19T19:00:00Z"),
    );
  });

  it("keep the past ones in the list, closed", () => {
    const starts = startTimes("2026-11-19", context("2026-11-19T21:30:00Z"));
    expect(starts).toHaveLength(14);
    expect(starts.filter(({ open }) => open).map(({ start }) => start)).toEqual([
      at("2026-11-19T22:00:00Z"),
      at("2026-11-19T23:00:00Z"),
    ]);
  });

  it("cannot be picked past the seventh day", () => {
    expect(firstOpen("2026-11-25", context(morning))).toEqual(at("2026-11-25T10:00:00Z"));
    expect(clocks("2026-11-26", context(morning))).toEqual(evening);
    expect(firstOpen("2026-11-26", context(morning))).toBeUndefined();
  });

  it("are the usual ones on the spring night, when 02:00 is skipped", () => {
    const slots = context("2026-03-27T07:00:00Z");
    expect(clocks("2026-03-27", slots)).toEqual(evening);
    expect(startTimes("2026-03-27", slots).at(-1)?.start).toEqual(at("2026-03-27T23:00:00Z"));
  });

  it("show 01:00 once on the autumn night, though it happens twice", () => {
    const slots = context("2026-10-23T07:00:00Z");
    expect(clocks("2026-10-23", slots)).toEqual(evening);
    expect(startTimes("2026-10-23", slots).at(-1)?.start).toEqual(at("2026-10-23T22:00:00Z"));
  });

  it("show no time twice on the autumn night with half-hour steps", () => {
    const slots = context("2026-10-23T07:00:00Z", { rules: { stepMinutes: 30 } });
    const shown = clocks("2026-10-23", slots);
    expect(shown.slice(-2)).toEqual(["01:00", "01:30"]);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("never offer the second coming of a time, also when the steps miss the first", () => {
    // In steps of 2 hours the autumn night has 00:00, then only the second 01:00.
    const slots = context("2026-10-23T07:00:00Z", { rules: { stepMinutes: 120 } });
    expect(clocks("2026-10-23", slots).slice(-2)).toEqual(["22:00", "00:00"]);
  });

  it("are all there on the autumn night when the override says that nothing comes twice", () => {
    const slots = context("2026-10-23T07:00:00Z", { schedule: { utcOffsetMinutes: 120 } });
    expect(clocks("2026-10-23", slots)).toEqual(evening);
  });

  it("follow the offset override", () => {
    const slots = context(morning, { schedule: { utcOffsetMinutes: 180 } });
    expect(clocks("2026-11-19", slots)).toEqual(evening);
    expect(startTimes("2026-11-19", slots)[0]?.start).toEqual(at("2026-11-19T09:00:00Z"));
  });
});

describe("the default window", () => {
  it("is the next slot and the shortest length", () => {
    expect(defaultWindow(context("2026-11-19T17:20:00Z"))).toEqual({
      start: at("2026-11-19T18:00:00Z"),
      end: at("2026-11-19T19:00:00Z"),
    });
  });

  it("lasts the shortest booking, not one step", () => {
    expect(defaultWindow(context("2026-11-19T17:20:00Z", { rules: { stepMinutes: 30 } }))).toEqual({
      start: at("2026-11-19T17:30:00Z"),
      end: at("2026-11-19T18:30:00Z"),
    });
  });

  it("is opening time while the center is closed for the night", () => {
    // 04:00 in Bethlehem.
    expect(defaultWindow(context("2026-11-20T02:00:00Z"))?.start).toEqual(
      at("2026-11-20T10:00:00Z"),
    );
  });

  it("moves to the next day when tonight has no start left", () => {
    // 00:55, five minutes before the last start.
    expect(defaultWindow(context("2026-11-19T22:55:00Z"))?.start).toEqual(
      at("2026-11-20T10:00:00Z"),
    );
  });

  it("skips closed days", () => {
    const closures: Day[] = ["2026-11-19", "2026-11-20"];
    expect(defaultWindow(context(morning, { schedule: { closures } }))?.start).toEqual(
      at("2026-11-21T10:00:00Z"),
    );
  });

  it("is null when nothing is left in the bookable days", () => {
    expect(defaultWindow(context(morning, { hours: { closed: true } }))).toBeNull();
    const tonightOnly = context("2026-11-19T22:55:00Z", { rules: { horizonDays: 1 } });
    expect(defaultWindow(tonightOnly)).toBeNull();
  });
});

describe("the longest length", () => {
  const longest = (start: string, day: Day, changes?: Changes) =>
    longestFrom(at(start), day, context(morning, changes));

  it("is the rules' maximum early in the evening", () => {
    expect(longest("2026-11-19T18:00:00Z", "2026-11-19")).toBe(360);
  });

  it("stops at closing, after midnight too", () => {
    expect(longest("2026-11-19T21:00:00Z", "2026-11-19")).toBe(180);
    expect(longest("2026-11-19T23:00:00Z", "2026-11-19")).toBe(60);
    expect(longest("2026-11-19T20:00:00Z", "2026-11-19", { hours: { closes: "00:00" } })).toBe(120);
  });

  it("is a length the steps can reach", () => {
    // 100 minutes are left before closing at 01:40.
    expect(longest("2026-11-19T22:00:00Z", "2026-11-19", { hours: { closes: "01:40" } })).toBe(60);
    const rules = { minMinutes: 90, maxMinutes: 200, stepMinutes: 60 };
    expect(longest("2026-11-19T18:00:00Z", "2026-11-19", { rules })).toBe(150);
  });

  it("is zero when the start is not in that day's period, or leaves too little time", () => {
    expect(longest("2026-11-19T09:00:00Z", "2026-11-19")).toBe(0);
    expect(longest("2026-11-20T00:00:00Z", "2026-11-19")).toBe(0);
    expect(longest("2026-11-19T18:00:00Z", "2026-11-20")).toBe(0);
    expect(longest("2026-11-19T23:30:00Z", "2026-11-19")).toBe(0);
    const closures: Day[] = ["2026-11-19"];
    expect(longest("2026-11-19T18:00:00Z", "2026-11-19", { schedule: { closures } })).toBe(0);
  });

  it("counts real minutes on the nights when the clock changes", () => {
    // From 00:00 until closing: 3 hours in autumn, 2 in spring.
    expect(longest("2026-10-23T21:00:00Z", "2026-10-23")).toBe(180);
    expect(longest("2026-03-27T22:00:00Z", "2026-03-27")).toBe(120);
  });
});
