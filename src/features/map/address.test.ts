import { describe, expect, it } from "vitest";
import { readMapState, writeMapState } from "./address";

const read = (query: string, max = 10) => readMapState(new URLSearchParams(query), max);

describe("reading the address", () => {
  it("takes the filters, the floor and the selection", () => {
    expect(read("d=pc&t=vip&s=20,21&floor=1")).toEqual({
      device: "pc",
      tier: "vip",
      floor: 1,
      picked: ["pc-20", "pc-21"],
    });
    expect(read("d=race&s=R1").picked).toEqual(["race-1"]);
    expect(read("d=ps5&floor=all").floor).toBe("all");
  });

  it("counts what it cannot read as not given", () => {
    expect(read("d=xbox&t=gold&s=99,,x&floor=7")).toEqual(read(""));
    expect(read("floor=all").floor).toBeNull();
    expect(read("d=race&t=vip").tier).toBeNull();
  });

  it("turns Racing on for the racing seat in a typed address", () => {
    expect(read("s=R1")).toEqual({ device: "race", tier: null, floor: null, picked: ["race-1"] });
    expect(read("s=R1,01").picked).toEqual(["race-1"]);
    expect(read("d=pc&s=R1")).toMatchObject({ device: "pc", picked: [] });
  });

  it("keeps only what the app could have picked together", () => {
    expect(read("s=01,01,P1,02").picked).toEqual(["pc-01", "pc-02"]);
    expect(read("d=pc&t=vip&s=01,20,P7").picked).toEqual(["pc-20"]);
    expect(read("s=01,02,05", 2).picked).toEqual(["pc-01", "pc-02"]);
  });
});

describe("writing the address", () => {
  it("leaves unknown parameters alone and keeps commas and colons readable", () => {
    const state = read("d=pc&s=20,21");
    expect(writeMapState("?at=20:00&len=120&day=2026-11-20&d=ps5&floor=0", state)).toBe(
      "?at=20:00&len=120&day=2026-11-20&d=pc&s=20,21",
    );
  });

  it("is empty when nothing is chosen", () => {
    expect(writeMapState("?d=pc&t=vip&s=20&floor=1", read(""))).toBe("");
  });

  it("reads back what it wrote", () => {
    const state = read("d=ps5&t=vip&s=P7&floor=all");
    expect(read(writeMapState("", state))).toEqual(state);
  });
});
