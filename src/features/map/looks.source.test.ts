import { describe, expect, it } from "vitest";
import { cameraFor, type MapView } from "./camera";
import { stations, zones, type StationId } from "./geometry";
import { isLit, stationLook, zoneLook, type MapFilter, type Paint } from "./looks";
import { sampleStates } from "./sampleStates";
import { sourceView, type SourceSettings } from "./testing";

/* Every filter, on days with different bookings, with and without picks: ours equals the design's. */

const picked: StationId[] = ["pc-01", "pc-03", "pc-20", "pc-21", "ps-1", "ps-7", "race-1"];
const pickedInSource = [1, 3, 20, 21, "P1", "P7", "R1"];

const filters = ([null, "pc", "ps5", "race"] as const).flatMap((device) =>
  ([null, "regular", "vip"] as const).map((tier): MapFilter => ({ device, tier })),
);
const cases = filters.flatMap((filter) =>
  [0, 1, 2, 3].flatMap((day) => [true, false].map((withPicks) => ({ ...filter, day, withPicks }))),
);

const seatFills: Record<string, Paint> = {
  "#1E282C": "free",
  "url(#gl-hatch)": "booked",
  "#3A464B": "playing",
  "#FDAD07": "picked",
};
const beams: Record<string, string | null> = { "0": null, "0.2": "soft", "0.5": "strong" };

function opacity(style: string): number {
  return Number(/opacity: ([\d.]+)/.exec(style)?.[1]);
}

describe.each(cases)("$device $tier, day $day, picks $withPicks", (settings) => {
  const { day, withPicks, ...filter } = settings;
  const source = sourceView({
    device: filter.device ?? "",
    tier: filter.tier ?? "",
    day,
    selected: withPicks ? pickedInSource : [],
  });
  const dimmed = filter.tier === "vip" ? 0.18 : 0.35;

  it("gives every station the design's look", () => {
    const states = sampleStates(day);
    const ours = stations.map((station) => {
      const isPicked = withPicks && picked.includes(station.id);
      const look = stationLook(station, states[station.id], isPicked, filter);
      return { label: station.label, ...look };
    });
    const theirs = [...source.groundStations, ...source.upperStations].map((station) => ({
      label: station.num,
      paint: seatFills[station.seatFill],
      // A picked station's screen is amber too, with or without the VIP effect.
      hasAmberScreen: station.tvFill === "#FDAD07",
      isDimmed: opacity(station.style) === dimmed,
      beam: beams[station.beamOp],
      isGlowing: station.style.includes("drop-shadow"),
      powerDelayMs:
        station.fxCls === "gl-on" ? parseInt(station.fx.split(": ")[1] ?? "", 10) : null,
      hasTag: Boolean(station.hasStatus),
    }));
    expect(ours).toEqual(theirs);
  });

  it("gives every zone the design's look", () => {
    const theirs = [...source.groundZones, ...source.upperZones].map((zone) => {
      if (zone.vipOn) return "spotlit";
      if (zone.barsOn) return "lit";
      return opacity(zone.style) === dimmed ? "dimmed" : "idle";
    });
    expect(zones.map((zone) => zoneLook(zone, filter))).toEqual(theirs);
  });
});

describe("the camera stands where the design's does", () => {
  const sizes = [
    { w: 358, h: 498 },
    { w: 680, h: 540 },
    { w: 288, h: 420 },
  ];
  const views: [MapView, SourceSettings][] = [
    ["center", {}],
    [0, { floor: "g" }],
    [1, { floor: "u" }],
    ["lit", { focus: true }],
  ];
  const all = sizes.flatMap((size) =>
    views.flatMap(([view, settings]) =>
      filters.map((filter) => ({ size, view, settings, filter })),
    ),
  );

  it.each(all)("$view of $size.w x $size.h with $filter.device $filter.tier", (one) => {
    const { size, view, settings, filter } = one;
    const { scale, tx, ty } = sourceView({
      ...settings,
      device: filter.device ?? "",
      tier: filter.tier ?? "",
      viewW: size.w,
      viewH: size.h,
    });
    const lit = zones.filter((zone) => isLit(zone, filter));
    const camera = cameraFor(view, lit, size);
    expect(camera.scale).toBeCloseTo(Number(scale), 3);
    expect(camera.x).toBeCloseTo(Number(tx), 0);
    expect(camera.y).toBeCloseTo(Number(ty), 0);
  });
});
