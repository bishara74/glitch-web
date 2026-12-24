// @vitest-environment node
import { describe, expect, it } from "vitest";
import { prices } from "@/server/map/prices";
import { pricesFor, unitsIn, zoneName } from "./panel";

const none = { device: null, tier: null } as const;
const vipPcs = { device: "pc", tier: "vip" } as const;

describe("the panel's zone line", () => {
  it("names the room of the picks", () => {
    expect(zoneName(["pc-20", "pc-21"], vipPcs)).toBe("vip1");
    expect(zoneName(["pc-25"], vipPcs)).toBe("vip2");
    expect(zoneName(["pc-20", "pc-25"], vipPcs)).toBe("pcVip");
    expect(zoneName(["pc-01", "pc-20"], none)).toBe("pc");
  });

  it("follows the filter while nothing is picked", () => {
    expect(zoneName([], vipPcs)).toBe("pcVip");
    expect(zoneName([], { device: null, tier: "vip" })).toBe("vip");
    expect(zoneName([], { device: "race", tier: null })).toBe("racing");
    expect(zoneName([], none)).toBe("none");
  });
});

describe("the price", () => {
  const amounts = (...args: Parameters<typeof pricesFor>) => pricesFor(...args).map((p) => p.ils);

  it("is the picked zones', one entry an amount", () => {
    expect(amounts(prices, ["pc-20", "pc-25"], none)).toEqual([12]);
    expect(amounts(prices, ["pc-20", "pc-01"], none)).toEqual([8, 12]);
  });

  it("shows before a pick only when the filter tells it", () => {
    expect(amounts(prices, [], vipPcs)).toEqual([12]);
    expect(amounts(prices, [], { device: "race", tier: null })).toEqual([10]);
    expect(amounts(prices, [], { device: "ps5", tier: null })).toEqual([]);
  });

  it("is charged by the hour, the racing seat by the half hour", () => {
    expect(unitsIn(120, { ils: 12, unit: "person-hour" })).toBe(2);
    expect(unitsIn(90, { ils: 10, unit: "seat-half-hour" })).toBe(3);
  });
});
