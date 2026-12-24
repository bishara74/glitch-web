import { describe, expect, it } from "vitest";
import {
  canAdd,
  dropStations,
  pressDevice,
  pressFloor,
  pressStation,
  pressTier,
  pressZone,
  type MapState,
} from "./choices";
import { zones, type ZoneId } from "./geometry";

const empty: MapState = { device: null, tier: null, floor: null, picked: [] };
const vipPcs: MapState = { device: "pc", tier: "vip", floor: null, picked: ["pc-20", "pc-21"] };
const zone = (id: ZoneId) => zones.find((each) => each.id === id) ?? expect.fail(id);

describe("the filters", () => {
  it("start the selection afresh and take the camera back to the lit zones", () => {
    const overview = { ...vipPcs, floor: "all" as const };
    expect(pressDevice(overview, "ps5")).toEqual({ ...empty, device: "ps5", tier: "vip" });
    expect(pressTier(overview, "regular")).toEqual({ ...empty, device: "pc", tier: "regular" });
  });

  it("clear when the pressed one is pressed again, which the bar reports as null", () => {
    expect(pressDevice(vipPcs, null)).toEqual({ ...empty, tier: "vip" });
    expect(pressTier(vipPcs, null)).toEqual({ ...empty, device: "pc" });
  });

  it("drop Regular and VIP for Racing, and refuse them while it is on", () => {
    const racing = pressDevice(vipPcs, "race");
    expect(racing).toEqual({ ...empty, device: "race" });
    expect(pressTier(racing, "vip")).toBe(racing);
  });
});

describe("a pressed zone", () => {
  it("sets both filters to its own and drops the selection", () => {
    expect(pressZone(zone("pc-vip-2"))).toEqual({ ...empty, device: "pc", tier: "vip" });
    expect(pressZone(zone("ps5-regular"))).toEqual({ ...empty, device: "ps5", tier: "regular" });
    expect(pressZone(zone("racing"))).toEqual({ ...empty, device: "race" });
  });
});

describe("a floor button", () => {
  it("leaves the filters and the selection", () => {
    expect(pressFloor(vipPcs, 1)).toEqual({ ...vipPcs, floor: 1 });
    expect(pressFloor(vipPcs, null)).toEqual({ ...vipPcs, floor: "all" });
  });

  it("needs no word for the whole center while nothing is filtered", () => {
    expect(pressFloor({ ...empty, floor: 0 }, null)).toEqual(empty);
  });
});

describe("stations taken by others", () => {
  it("leave the selection, and only they", () => {
    expect(dropStations(vipPcs, ["pc-20", "pc-05"]).picked).toEqual(["pc-21"]);
  });
});

describe("a pressed station", () => {
  it("joins the selection and leaves it on a second press", () => {
    const more = pressStation(vipPcs, "pc-15", 10);
    expect(more.picked).toEqual(["pc-20", "pc-21", "pc-15"]);
    expect(pressStation(more, "pc-20", 10).picked).toEqual(["pc-21", "pc-15"]);
  });

  it("turns Racing on when it is the racing seat", () => {
    const regular: MapState = { ...empty, tier: "regular", picked: ["pc-01"] };
    expect(pressStation(regular, "race-1", 10)).toEqual({
      ...empty,
      device: "race",
      picked: ["race-1"],
    });
    const on: MapState = { ...empty, device: "race", picked: ["race-1"] };
    expect(pressStation(on, "race-1", 10).picked).toEqual([]);
  });

  it("keeps to one device type", () => {
    const regular: MapState = { ...empty, tier: "regular", picked: ["pc-01"] };
    expect(canAdd(regular.picked, "ps-1", 10)).toBe(false);
    expect(pressStation(regular, "ps-1", 10)).toBe(regular);
    expect(pressStation(regular, "pc-02", 10).picked).toEqual(["pc-01", "pc-02"]);
  });

  it("stops at the number a booking may hold, and can still be taken out", () => {
    expect(pressStation(vipPcs, "pc-15", 2)).toBe(vipPcs);
    expect(pressStation(vipPcs, "pc-20", 2).picked).toEqual(["pc-21"]);
  });
});
