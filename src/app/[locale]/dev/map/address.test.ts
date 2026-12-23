import { describe, expect, it } from "vitest";
import { readAddress } from "./address";

describe("the address of the map page", () => {
  it("opens the whole center at the phone's size when it says nothing", () => {
    expect(readAddress({})).toMatchObject({
      picked: [],
      filter: { device: null, tier: null },
      view: "center",
      size: { w: 358, h: 498 },
      onCard: false,
    });
  });

  it("moves a phone to the lit zones, whatever the floor", () => {
    const map = readAddress({ d: "pc", t: "vip", floor: "1", s: "20,P1" });
    expect(map).toMatchObject({ view: "lit", picked: ["pc-20", "ps-1"] });
  });

  it("keeps a desktop on the whole center", () => {
    expect(readAddress({ d: "pc", w: "680", h: "500" })).toMatchObject({
      view: "center",
      onCard: true,
    });
  });

  it("reads the floor and the day", () => {
    const map = readAddress({ floor: "1", day: "2026-11-22" });
    expect(map.view).toBe(1);
    expect(map.states["ps-7"].kind).toBe("booked");
    expect(map.states["pc-11"].kind).toBe("free");
  });

  it("takes what it cannot read as not given", () => {
    const odd = { d: "xbox", t: ["vip", "vip"], s: "99,,07", day: "soon", floor: "7", w: "wide" };
    expect(readAddress(odd)).toEqual({ ...readAddress({}), picked: ["pc-07"] });
  });
});
