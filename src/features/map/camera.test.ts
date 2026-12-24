import { describe, expect, it } from "vitest";
import { cameraFor, isInView, viewFor, type MapView } from "./camera";
import { zones } from "./geometry";

const phone = { w: 358, h: 498 };
const desktop = { w: 680, h: 540 };
const none = { device: null, tier: null };
const pcs = { device: "pc", tier: "regular" } as const;

describe("where the camera goes", () => {
  it("shows the whole center, or a floor, while nothing is filtered", () => {
    expect(viewFor(none, null, phone)).toBe("center");
    expect(viewFor(none, 1, phone)).toBe(1);
  });

  it("moves a phone to the lit zones, until a floor button says otherwise", () => {
    expect(viewFor(pcs, null, phone)).toBe("lit");
    expect(viewFor(pcs, 0, phone)).toBe(0);
    expect(viewFor(pcs, "all", phone)).toBe("center");
  });

  it("keeps a desktop on the whole center", () => {
    expect(viewFor(pcs, null, desktop)).toBe("center");
    expect(viewFor(pcs, 1, desktop)).toBe("center");
  });
});

describe("the camera", () => {
  it("fits the lit zone and 10px round it, in the middle of the window", () => {
    const lit = zones.filter(({ id }) => id === "pc-regular");
    const { x, y, scale } = cameraFor("lit", lit, phone);
    // The zone is 110 by 330 at (124, 370) in the world, and 1.7 is the most it grows.
    expect(scale).toBeCloseTo(Math.min(358 / 130, (498 - 56) / 350, 1.7), 5);
    expect(x + (124 + 55) * scale).toBeCloseTo(179, 5);
    expect(y + (370 + 165) * scale).toBeCloseTo((498 - 56) / 2, 5);
  });
});

describe("what the camera leaves out", () => {
  const inView = (view: MapView) => {
    const camera = cameraFor(view, [], phone);
    return zones.filter((zone) => isInView(zone, camera, phone)).map(({ id }) => id);
  };

  it("is nothing while the whole center shows", () => {
    expect(inView("center")).toHaveLength(zones.length);
  });

  it("is the other floor's zones while one floor shows", () => {
    expect(inView(1)).toEqual(["ps5-vip-1", "ps5-vip-2"]);
    expect(inView(0)).toEqual(["ps5-regular", "racing", "pc-vip-1", "pc-regular", "pc-vip-2"]);
  });
});
