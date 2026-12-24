// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Schedule } from "@/lib/time";
import type { BookingRules } from "./rules";
import { listedDays, readDay, referenceWindow, unnamedDay, writeDay } from "./window";

const schedule: Schedule = {
  hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    opens: "12:00",
    closes: "02:00",
    closed: false,
  })),
  closures: ["2026-11-21"],
  utcOffsetMinutes: null,
};
const rules: BookingRules = {
  minMinutes: 60,
  maxMinutes: 360,
  stepMinutes: 60,
  horizonDays: 7,
  leadMinutes: 10,
  walkinBufferMinutes: 60,
  maxStations: 10,
  bookingEnabled: true,
};
const at = (time: string) => ({ now: new Date(`2026-11-19T${time}:00+02:00`), schedule, rules });
const context = at("19:45");
const times = (day: `${number}-${number}-${number}`, from: string | null, len: string | null) => {
  const { window, isCustom } = referenceWindow(day, context, from, len);
  return { start: window?.start.toISOString(), end: window?.end.toISOString(), isCustom };
};

describe("the day in the address", () => {
  const days = listedDays(context);

  it("lists seven days, today's first", () => {
    expect(days).toHaveLength(7);
    expect(days[0]).toBe("2026-11-19");
  });

  it.each([null, "", "2026-11-18", "2026-11-26", "tomorrow"])("reads %s as today", (value) => {
    expect(readDay(value, days, "2026-11-19")).toBe("2026-11-19");
  });

  it("is today while today has a start, then the next day that has one", () => {
    expect(unnamedDay(context)).toBe("2026-11-19");
    // 01:00 on the 20th still belongs to the 19th, whose last start has gone.
    const late = { ...context, now: new Date("2026-11-20T01:00:00+02:00") };
    expect(unnamedDay(late)).toBe("2026-11-20");
    // The 21st is closed.
    expect(unnamedDay({ ...context, now: new Date("2026-11-21T15:00:00+02:00") })).toBe(
      "2026-11-22",
    );
  });

  it("writes today while a page without a day would show another", () => {
    expect(writeDay("?d=pc", "2026-11-19", "2026-11-19", "2026-11-20")).toBe(
      "?d=pc&day=2026-11-19",
    );
    expect(writeDay("", "2026-11-20", "2026-11-19", "2026-11-20")).toBe("?day=2026-11-20");
  });

  it("is written without today, and clears the selection", () => {
    expect(writeDay("?d=pc&s=01,02", "2026-11-20", "2026-11-19")).toBe("?d=pc&day=2026-11-20");
    expect(writeDay("?d=pc&day=2026-11-20&s=01", "2026-11-19", "2026-11-19")).toBe("?d=pc");
    expect(writeDay("?day=2026-11-20", "2026-11-19", "2026-11-19")).toBe("");
  });
});

describe("the reference window", () => {
  it("is the next start and the shortest length", () => {
    expect(times("2026-11-19", null, null)).toEqual({
      start: "2026-11-19T18:00:00.000Z",
      end: "2026-11-19T19:00:00.000Z",
      isCustom: false,
    });
  });

  it("starts another day at its opening", () => {
    expect(times("2026-11-20", null, null).start).toBe("2026-11-20T10:00:00.000Z");
  });

  it("takes a start and a length that can be booked", () => {
    expect(times("2026-11-19", "21:00", "180")).toEqual({
      start: "2026-11-19T19:00:00.000Z",
      end: "2026-11-19T22:00:00.000Z",
      isCustom: true,
    });
  });

  it.each([
    ["13:00", "90"],
    ["21:30", "1000"],
    ["x", "-60"],
  ])("passes over at=%s and len=%s", (from, len) => {
    expect(times("2026-11-19", from, len)).toEqual(times("2026-11-19", null, null));
  });

  it("has none on a closed day", () => {
    expect(referenceWindow("2026-11-21", context, null, null)).toEqual({
      window: null,
      isCustom: false,
    });
  });

  it("has none once the last start of the day has gone", () => {
    expect(referenceWindow("2026-11-18", at("01:30"), "21:00", null).window).toBeNull();
  });
});
