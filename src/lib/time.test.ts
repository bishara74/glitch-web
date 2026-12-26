// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  addDays,
  businessDay,
  clockTime,
  dayOf,
  isOpen,
  openingPeriod,
  startOfDay,
  type OpeningHours,
  type Schedule,
} from "./time";

const at = (utc: string) => new Date(utc);
const hour = 60 * 60 * 1000;

/** Every day from 12:00 to 02:00, as seeded, unless a test says otherwise. */
function schedule(changes: Partial<Schedule> = {}, hours: Partial<OpeningHours> = {}): Schedule {
  return {
    hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      opens: "12:00:00",
      closes: "02:00:00",
      closed: false,
      ...hours,
    })),
    closures: [],
    utcOffsetMinutes: null,
    ...changes,
  };
}

/** The same week with one weekday changed. 0 is Sunday. */
function exceptOn(weekday: number, change: Partial<OpeningHours>): Schedule {
  const hours = schedule().hours.map((row) =>
    row.weekday === weekday ? { ...row, ...change } : row,
  );
  return schedule({ hours });
}

describe("the start of a day", () => {
  it("is midnight in Bethlehem, in winter, in summer and with an offset", () => {
    expect(startOfDay("2026-12-23").toISOString()).toBe("2026-12-22T22:00:00.000Z");
    expect(startOfDay("2026-07-01").toISOString()).toBe("2026-06-30T21:00:00.000Z");
    expect(startOfDay("2026-12-23", { utcOffsetMinutes: 180 }).toISOString()).toBe(
      "2026-12-22T21:00:00.000Z",
    );
  });
});

describe("the opening period of a day", () => {
  it("runs across midnight when closing is earlier than opening", () => {
    // Winter: UTC+2.
    expect(openingPeriod("2026-11-19", schedule())).toEqual({
      opens: at("2026-11-19T10:00:00Z"),
      closes: at("2026-11-20T00:00:00Z"),
    });
  });

  it("stays inside the day when closing is later than opening", () => {
    const hours = schedule({}, { opens: "10:30", closes: "22:15" });
    expect(openingPeriod("2026-07-15", hours)).toEqual({
      opens: at("2026-07-15T07:30:00Z"),
      closes: at("2026-07-15T19:15:00Z"),
    });
  });

  // Postgres writes the end of a day as 24:00 as well as 00:00.
  it.each(["00:00:00", "24:00:00"])("can end exactly at midnight (%s)", (closes) => {
    expect(openingPeriod("2026-11-19", schedule({}, { closes }))).toEqual({
      opens: at("2026-11-19T10:00:00Z"),
      closes: at("2026-11-19T22:00:00Z"),
    });
  });

  it("is missing on a closed weekday, and on a weekday without hours", () => {
    // 20 November 2026 is a Friday.
    expect(openingPeriod("2026-11-20", exceptOn(5, { closed: true }))).toBeNull();
    expect(openingPeriod("2026-11-19", exceptOn(5, { closed: true }))).not.toBeNull();
    expect(openingPeriod("2026-11-20", schedule({ hours: [] }))).toBeNull();
  });

  it("is missing on a closure, which leaves the evening before alone", () => {
    const closed = schedule({ closures: ["2026-11-20"] });
    expect(openingPeriod("2026-11-20", closed)).toBeNull();
    expect(openingPeriod("2026-11-19", closed)?.closes).toEqual(at("2026-11-20T00:00:00Z"));
  });

  it("refuses what is not a day or not a time", () => {
    expect(() => openingPeriod("2026-02-30", schedule())).toThrow(RangeError);
    expect(() => openingPeriod("2026-11-19", schedule({}, { opens: "noon" }))).toThrow(RangeError);
  });
});

describe("the nights when the clock changes", () => {
  it("lose no hour in spring: 02:00 does not exist, so closing is the moment it is skipped", () => {
    const period = openingPeriod("2026-03-27", schedule());
    expect(period).toEqual({
      opens: at("2026-03-27T10:00:00Z"),
      closes: at("2026-03-28T00:00:00Z"),
    });
    expect(clockTime(at("2026-03-28T00:00:00Z"))).toBe("03:00");
    expect(openingPeriod("2026-03-28", schedule())?.opens).toEqual(at("2026-03-28T09:00:00Z"));
  });

  it("are an hour longer in autumn, because 01:00 to 02:00 happens twice", () => {
    expect(openingPeriod("2026-10-23", schedule())).toEqual({
      opens: at("2026-10-23T09:00:00Z"),
      closes: at("2026-10-24T00:00:00Z"),
    });
    expect(openingPeriod("2026-10-24", schedule())?.opens).toEqual(at("2026-10-24T10:00:00Z"));
  });

  it("close at the first of two equal times, so nothing is sold after closing", () => {
    const hours = schedule({}, { closes: "01:30" });
    expect(openingPeriod("2026-10-23", hours)?.closes).toEqual(at("2026-10-23T22:30:00Z"));
  });

  it("read a skipped closing time as that long after midnight", () => {
    const hours = schedule({}, { closes: "02:30" });
    expect(openingPeriod("2026-03-27", hours)?.closes).toEqual(at("2026-03-28T00:30:00Z"));
  });
});

describe("the offset override", () => {
  const summerTime = schedule({ utcOffsetMinutes: 180 });

  it("moves the opening period, the day and the clock together", () => {
    // November is UTC+2 in the time zone data.
    expect(openingPeriod("2026-11-19", summerTime)).toEqual({
      opens: at("2026-11-19T09:00:00Z"),
      closes: at("2026-11-19T23:00:00Z"),
    });
    const moment = at("2026-11-19T21:30:00Z");
    expect([dayOf(moment), clockTime(moment)]).toEqual(["2026-11-19", "23:30"]);
    expect([dayOf(moment, summerTime), clockTime(moment, summerTime)]).toEqual([
      "2026-11-20",
      "00:30",
    ]);
  });

  it("counts when it is zero", () => {
    expect(clockTime(at("2026-11-19T21:30:00Z"), { utcOffsetMinutes: 0 })).toBe("21:30");
  });

  it("decides whose evening it is", () => {
    // 01:30 by the time zone data, but 02:30 and closed by the override.
    const moment = at("2026-11-19T23:30:00Z");
    expect(businessDay(moment, schedule())).toBe("2026-11-19");
    expect(businessDay(moment, summerTime)).toBe("2026-11-20");
    expect(isOpen(moment, schedule())).toBe(true);
    expect(isOpen(moment, summerTime)).toBe(false);
  });
});

describe("the offset override near midnight", () => {
  it("decides the calendar day when nothing is open", () => {
    // 23:30 by the time zone data, 00:30 by the override, and closed since midnight in both.
    const hours = schedule({ utcOffsetMinutes: 180 }, { closes: "00:00" });
    expect(businessDay(at("2026-11-19T21:30:00Z"), hours)).toBe("2026-11-20");
  });

  it("decides which periods can hold the moment", () => {
    // 23:05 by the override: the period of the day before still has 10 minutes to go.
    const hours = schedule({ utcOffsetMinutes: 120 }, { opens: "23:30", closes: "23:15" });
    expect(isOpen(at("2026-07-15T21:05:00Z"), hours)).toBe(true);
  });
});

describe("the business day", () => {
  it.each([
    ["2026-11-19T10:00:00Z", "2026-11-19", "opening"],
    ["2026-11-19T21:59:59Z", "2026-11-19", "a second before midnight"],
    ["2026-11-19T23:00:00Z", "2026-11-19", "01:00, still the evening before"],
    ["2026-11-19T23:59:59Z", "2026-11-19", "a second before closing"],
    ["2026-11-20T00:00:00Z", "2026-11-20", "closing"],
    ["2026-11-20T07:00:00Z", "2026-11-20", "09:00, before opening"],
  ])("at %s is %s (%s)", (moment, day) => {
    expect(businessDay(at(moment), schedule())).toBe(day);
  });

  it("is the calendar day at 01:00 when the evening before was closed", () => {
    const closed = schedule({ closures: ["2026-11-19"] });
    expect(businessDay(at("2026-11-19T23:00:00Z"), closed)).toBe("2026-11-20");
  });

  it("stays the evening before through both autumn hours of 01:00", () => {
    expect(businessDay(at("2026-10-23T22:30:00Z"), schedule())).toBe("2026-10-23");
    expect(businessDay(at("2026-10-23T23:30:00Z"), schedule())).toBe("2026-10-23");
    expect(businessDay(at("2026-10-24T00:00:00Z"), schedule())).toBe("2026-10-24");
  });

  it("never goes back and never skips a day, in any hour of the year", () => {
    let previous = businessDay(at("2026-01-01T00:00:00Z"), schedule());
    for (let time = Date.UTC(2026, 0, 1); time < Date.UTC(2027, 0, 1); time += hour) {
      const day = businessDay(new Date(time), schedule());
      if (day !== previous) expect(day).toBe(addDays(previous, 1));
      previous = day;
    }
    expect(previous).toBe("2026-12-31");
  });
});

describe("open", () => {
  it("includes the moment of opening and not that of closing", () => {
    expect(isOpen(at("2026-11-19T09:59:59Z"), schedule())).toBe(false);
    expect(isOpen(at("2026-11-19T10:00:00Z"), schedule())).toBe(true);
    expect(isOpen(at("2026-11-19T23:59:59Z"), schedule())).toBe(true);
    expect(isOpen(at("2026-11-20T00:00:00Z"), schedule())).toBe(false);
  });

  it("reaches as far as the margin on both sides", () => {
    expect(isOpen(at("2026-11-19T09:29:59Z"), schedule(), 30)).toBe(false);
    expect(isOpen(at("2026-11-19T09:30:00Z"), schedule(), 30)).toBe(true);
    expect(isOpen(at("2026-11-20T00:29:59Z"), schedule(), 30)).toBe(true);
    expect(isOpen(at("2026-11-20T00:30:00Z"), schedule(), 30)).toBe(false);
  });

  it("reaches over midnight when a day opens or closes at 00:00", () => {
    const early = schedule({}, { opens: "00:00", closes: "08:00" });
    expect(isOpen(at("2026-11-19T21:45:00Z"), early)).toBe(false);
    expect(isOpen(at("2026-11-19T21:45:00Z"), early, 30)).toBe(true);
    const late = schedule({}, { closes: "00:00" });
    expect(isOpen(at("2026-11-19T22:15:00Z"), late)).toBe(false);
    expect(isOpen(at("2026-11-19T22:15:00Z"), late, 30)).toBe(true);
  });

  it("is never true on a closure, once the evening before has ended", () => {
    const closed = schedule({ closures: ["2026-11-20"] });
    expect(isOpen(at("2026-11-19T23:30:00Z"), closed)).toBe(true);
    expect(isOpen(at("2026-11-20T18:00:00Z"), closed, 30)).toBe(false);
  });
});
