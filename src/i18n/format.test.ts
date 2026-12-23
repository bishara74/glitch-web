// @vitest-environment node
import { describe, expect, it } from "vitest";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import * as format from "./format";
import type { Day } from "./format";

const words = {
  ar: { locale: "ar", t: (key: "today" | "tomorrow") => ar.days[key] },
  en: { locale: "en", t: (key: "today" | "tomorrow") => en.days[key] },
} as const;

describe("dates", () => {
  const months = [
    ...["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران"],
    ...["تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"],
  ];

  it.each(months)("%s is the Levantine month name", (name) => {
    const month = String(months.indexOf(name) + 1).padStart(2, "0");
    expect(format.formatDayMonth(`2026-${month}-05` as Day, "ar")).toBe(`5 ${name}`);
  });

  it("read as on the canvas", () => {
    expect(format.formatDate("2026-11-19", "ar")).toBe("الخميس 19 تشرين الثاني");
    expect(format.formatDate("2026-11-19", "en")).toBe("Thursday 19 November");
    expect(format.formatDayMonth("2026-11-21", "en")).toBe("21 November");
  });

  it("refuse what is not a day", () => {
    expect(() => format.formatDate("2026-13-40", "ar")).toThrow(RangeError);
    expect(() => format.formatDate("2026-02-30", "ar")).toThrow(RangeError);
    expect(() => format.addDays("2027-02-29", 1)).toThrow(RangeError);
  });
});

describe("near days", () => {
  // Winter time is UTC+2: 21:59 UTC is 23:59 in Bethlehem.
  const beforeMidnight = new Date("2026-11-19T21:59:59Z");
  const atMidnight = new Date("2026-11-19T22:00:00Z");

  it("change at midnight in Bethlehem, not in UTC", () => {
    expect(format.dayOf(beforeMidnight)).toBe("2026-11-19");
    expect(format.dayOf(atMidnight)).toBe("2026-11-20");
    expect(format.nearDay("2026-11-20", beforeMidnight)).toBe("tomorrow");
    expect(format.nearDay("2026-11-20", atMidnight)).toBe("today");
    expect(format.nearDay("2026-11-19", atMidnight)).toBeNull();
  });

  it("have names", () => {
    const name = (day: Day, locale: "ar" | "en") =>
      format.formatDayName(day, { now: beforeMidnight, ...words[locale] });
    expect(name("2026-11-19", "ar")).toBe("اليوم");
    expect(name("2026-11-20", "ar")).toBe("بكرا");
    expect(name("2026-11-21", "ar")).toBe("السبت");
    expect(name("2026-11-19", "en")).toBe("Today");
    expect(name("2026-11-20", "en")).toBe("Tomorrow");
    expect(name("2026-11-21", "en")).toBe("Sat");
  });

  it("show the number on the date button from the third day", () => {
    const button = (day: Day, locale: "ar" | "en") =>
      format.formatDayButton(day, { now: beforeMidnight, ...words[locale] });
    expect(button("2026-11-20", "ar")).toBe("بكرا");
    expect(button("2026-11-22", "ar")).toBe("الأحد 22");
    expect(button("2026-11-22", "en")).toBe("Sun 22");
  });

  it("cross months and years", () => {
    expect(format.addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(format.addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(format.addDays("2026-11-01", -1)).toBe("2026-10-31");
  });
});

describe("days when the clock changes", () => {
  const hour = 60 * 60 * 1000;

  /** The moments of 2026 when Bethlehem's distance to UTC changes, whatever the server's data says. */
  function changes(): Date[] {
    const found: Date[] = [];
    const offset = (time: number) => {
      const [hours = 0] = format.formatTime(new Date(time)).split(":").map(Number);
      return (hours - new Date(time).getUTCHours() + 24) % 24;
    };
    for (let time = Date.UTC(2026, 0, 1); time < Date.UTC(2027, 0, 1); time += hour) {
      if (offset(time) !== offset(time - hour)) found.push(new Date(time));
    }
    return found;
  }

  it("come twice a year, between UTC+2 and UTC+3", () => {
    expect(changes()).toHaveLength(2);
    expect(format.formatTime(new Date("2026-01-15T18:00:00Z"))).toBe("20:00");
    expect(format.formatTime(new Date("2026-07-15T18:00:00Z"))).toBe("21:00");
  });

  it("keep today and tomorrow right in every hour around them", () => {
    for (const change of changes()) {
      let previous = format.dayOf(new Date(change.getTime() - 48 * hour));
      for (let step = -47; step <= 48; step++) {
        const now = new Date(change.getTime() + step * hour);
        const today = format.dayOf(now);
        // The day stays or moves on by one: never back, never two.
        expect([previous, format.addDays(previous, 1)]).toContain(today);
        expect(format.nearDay(format.addDays(today, 1), now)).toBe("tomorrow");
        previous = today;
      }
    }
  });
});

describe("times, money and numbers", () => {
  it("use the 24-hour clock of Bethlehem", () => {
    const start = new Date("2026-11-19T18:00:00Z");
    const end = new Date("2026-11-19T22:00:00Z");
    expect(format.formatTimeRange(start, end)).toBe("\u206620:00–00:00\u2069");
    expect(format.formatTime(new Date("2026-11-19T07:05:00Z"))).toBe("09:05");
  });

  it("follow the offset that an owner forces", () => {
    const start = new Date("2026-11-19T18:00:00Z");
    const end = new Date("2026-11-19T20:00:00Z");
    expect(format.formatTime(start, { utcOffsetMinutes: 180 })).toBe("21:00");
    expect(format.formatTimeRange(start, end, { utcOffsetMinutes: 180 })).toBe(
      "\u206621:00–23:00\u2069",
    );
    expect(format.formatTime(start, { utcOffsetMinutes: null })).toBe("20:00");
  });

  it("put the shekel sign where each language has it", () => {
    expect(format.formatMoney(50, "ar")).toBe("50\u00a0₪");
    expect(format.formatMoney(50, "en")).toBe("₪50");
    expect(format.formatMoney(12.5, "ar")).toBe("12.50\u00a0₪");
    expect(format.formatMoney(1200, "en")).toBe("₪1,200");
    expect(format.formatMoney(0, "en")).toBe("₪0");
  });

  it("give PCs two digits and PS5s their name", () => {
    expect(format.formatStation(7)).toBe("07");
    expect(format.formatStation(34)).toBe("34");
    expect(format.formatStation("P6")).toBe("P6");
  });

  it("only ever write Western digits", () => {
    const now = new Date("2026-11-19T10:00:00Z");
    const all = [
      format.formatDate("2026-11-19", "ar"),
      format.formatDayButton("2026-11-22", { now, ...words.ar }),
      format.formatTime(now),
      format.formatMoney(1234.5, "ar"),
      format.formatNumber(1234567),
      format.countOf(12).digits,
    ].join(" ");
    expect(all).not.toMatch(/[٠-٩۰-۹]/);
  });
});
