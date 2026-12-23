import { describe, expect, it } from "vitest";
import {
  bracketPath,
  isStationId,
  plates,
  stationByLabel,
  stations,
  world,
  zones,
  type ZoneId,
} from "./geometry";
import type { Box } from "./glyphs";

function isInside(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const placed = stations.map(({ id, zone, x, y, glyph }) => ({
  id,
  zone,
  floor: zones.find(({ id: zoneId }) => zoneId === zone)?.floor,
  box: { x, y, w: glyph.w, h: glyph.h },
}));

describe("the zones", () => {
  it("are seven, inside their plate and clear of each other", () => {
    expect(zones).toHaveLength(7);
    for (const zone of zones) {
      expect(isInside(zone, { ...plates[zone.floor], x: 0, y: 0 }), zone.id).toBe(true);
      const neighbours = zones.filter(({ id, floor }) => id !== zone.id && floor === zone.floor);
      expect(neighbours.filter((other) => overlap(zone, other))).toEqual([]);
    }
  });

  it("sit on plates that lie inside the world, side by side", () => {
    for (const plate of plates) {
      expect(isInside(plate, { x: 0, y: 0, ...world })).toBe(true);
    }
    expect(overlap(plates[0], plates[1])).toBe(false);
  });
});

describe("the stations", () => {
  const pcs = (first: number, last: number) =>
    Array.from({ length: last - first + 1 }, (_, i) => String(first + i).padStart(2, "0"));

  it.each<[ZoneId, string[]]>([
    ["pc-regular", pcs(1, 14)],
    ["pc-vip-1", pcs(15, 24)],
    ["pc-vip-2", pcs(25, 34)],
    ["ps5-regular", ["P1", "P2", "P3", "P4", "P5"]],
    ["racing", ["R1"]],
    ["ps5-vip-1", ["P6"]],
    ["ps5-vip-2", ["P7"]],
  ])("of %s carry the right labels", (zone, labels) => {
    const inZone = stations.filter((station) => station.zone === zone);
    expect(inZone.map(({ label }) => label).sort()).toEqual(labels);
  });

  it("are 42, each inside its zone", () => {
    expect(placed).toHaveLength(42);
    for (const { id, zone, box } of placed) {
      const room = zones.find((candidate) => candidate.id === zone);
      expect(room && isInside(box, room), id).toBe(true);
    }
  });

  it("never overlap", () => {
    const pairs = placed.flatMap((a, index) =>
      placed
        .slice(index + 1)
        .filter((b) => a.floor === b.floor && overlap(a.box, b.box))
        .map((b) => `${a.id} and ${b.id}`),
    );
    expect(pairs).toEqual([]);
  });

  it("power on one by one, from 0, without a gap in any zone", () => {
    for (const { id } of zones) {
      const order = stations.filter(({ zone }) => zone === id).map(({ powerOrder }) => powerOrder);
      expect(order.sort((a, b) => a - b)).toEqual(order.map((_, index) => index));
    }
  });
});

describe("reading a station from the address bar", () => {
  it("knows ids", () => {
    expect(isStationId("pc-07")).toBe(true);
    expect(isStationId("ps-6")).toBe(true);
    expect(isStationId("race-1")).toBe(true);
  });

  it.each(["", "07", "P6", "pc-7", "pc-35", "ps-8", "R1", "PC-07", "toString"])(
    "refuses %j",
    (value) => {
      expect(isStationId(value)).toBe(false);
    },
  );

  it("finds a station by its label", () => {
    expect(stationByLabel("07")?.id).toBe("pc-07");
    expect(stationByLabel("P6")?.id).toBe("ps-6");
    expect(stationByLabel("35")).toBeUndefined();
    expect(stationByLabel("")).toBeUndefined();
  });
});

describe("the bracket of a VIP zone", () => {
  it("goes round the zone 5px outside, cut at the bottom left", () => {
    expect(bracketPath({ w: 108, h: 330 })).toBe(
      "M-5 13 V-5 H13 M95 -5 H113 V13 M113 317 V335 H95 M13 335 H3 L-5 327 V317",
    );
  });
});
