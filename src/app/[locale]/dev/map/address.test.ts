import { describe, expect, it } from "vitest";
import { readAddress } from "./address";

describe("the sample data of the map page", () => {
  it("is that of the pictures, at the phone's size, when the address says nothing", () => {
    expect(readAddress({})).toMatchObject({ size: { w: 358, h: 498 }, isBare: false });
  });

  it("reads the day and the size", () => {
    const map = readAddress({ day: "2026-11-22", w: "680", h: "540", bare: "1" });
    expect(map).toMatchObject({ size: { w: 680, h: 540 }, isBare: true });
    expect(map.states["ps-7"].kind).toBe("booked");
    expect(map.states["pc-11"].kind).toBe("free");
  });

  it("takes what it cannot read as not given", () => {
    const odd = { day: "soon", w: "wide", bare: "yes", booked: ["01", "02"] };
    expect(readAddress(odd)).toEqual(readAddress({}));
  });
});
