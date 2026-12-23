import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import { furniture, lineWidths, type FurnitureLook } from "./furniture";
import { bracketPath, plates, stations, world, zones } from "./geometry";
import type { Box } from "./glyphs";

/*
 * Runs the script inside the approved design and compares every number with ours, so the two can't
 * drift apart.
 */

interface SourceZone {
  style: string;
  label: string;
  br: string;
}

interface SourceStation {
  style: string;
  aria: string;
  num: string;
  vb: string;
  w: number;
  h: number;
  tv: Box;
  desk: Box;
  back: Box;
  armA: Box;
  armB: Box;
  seat: string;
  beam: string;
  nx: number;
  ny: number;
  pillStyle: string;
}

interface SourceView {
  W: number;
  H: number;
  u: { lx: number; ly: number; x: number; y: number };
  groundZones: SourceZone[];
  upperZones: SourceZone[];
  groundStations: SourceStation[];
  upperStations: SourceStation[];
}

// Version 2, until T-015 draws Version 3. T-015 points this at docs/design/Map.dc.html again.
const html = readFileSync("docs/design/previous/Map.dc.html", "utf8");

function sourceView(lang: "ar" | "en"): SourceView {
  const script = /data-dc-script[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  const base = class {
    constructor(readonly props: object) {}
  };
  const run = new Function("DCLogic", `${script}; return Component;`) as (
    logic: typeof base,
  ) => new (props: object) => { renderVals(): SourceView };
  const Component = run(base);
  return new Component({ lang, device: "", tier: "" }).renderVals();
}

const arabic = sourceView("ar");
const english = sourceView("en");

/** The numbers of "left: 8px; top: 262px; width: 108px; height: 330px". */
function numbers(style: string, ...names: string[]): number[] {
  return names.map((name) => Number(new RegExp(`(?:^|; )${name}: (-?\\d+)px`).exec(style)?.[1]));
}

describe("the map equals the approved design", () => {
  it("in the world, the plates and the floor labels", () => {
    const { u } = english;
    expect(world).toEqual({ w: english.W, h: english.H });
    expect(plates[0]).toMatchObject({ x: 0, y: 28, w: 358, h: 600, label: { x: 0, y: 0 } });
    expect(plates[1]).toMatchObject({ x: u.x, y: u.y, label: { x: u.lx, y: u.ly } });
    expect(html.match(/width: 358px; height: 600px; background/g)).toHaveLength(2);
  });

  it("in every zone, its bracket and its name", () => {
    const flat = (view: SourceView) => [...view.groundZones, ...view.upperZones];
    const names = flat(arabic).map(({ label }) => label);
    expect(
      zones.map((zone) => ({
        box: [zone.x, zone.y, zone.w, zone.h],
        bracket: bracketPath(zone),
        ar: ar.map.zoneNames[zone.id],
        en: en.map.zoneNames[zone.id],
      })),
    ).toEqual(
      flat(english).map(({ style, br, label }, index) => ({
        box: numbers(style, "left", "top", "width", "height"),
        bracket: br,
        ar: names[index],
        en: label,
      })),
    );
  });

  it("in every station: order, place, zone and drawing", () => {
    const seen = new Map<string, number>();
    const expected = [...english.groundStations, ...english.upperStations].map((station) => {
      const zone = station.aria.split(", ")[1] ?? "";
      const powerOrder = seen.get(zone) ?? 0;
      seen.set(zone, powerOrder + 1);
      const { w, h, tv, desk, back, armA, armB, seat, beam, nx, ny } = station;
      expect(station.vb).toBe(`0 0 ${w} ${h}`);
      return {
        label: station.num,
        zone,
        place: numbers(station.style, "left", "top"),
        powerOrder,
        // The source draws an empty desk where there is none.
        glyph: {
          ...{ w, h, screen: tv, desk: desk.w > 0 ? desk : null, back, armA, armB, seat, beam },
          number: { x: nx, y: ny },
          ...(zone.startsWith("VIP PS5") && { statusTag: { x: 60, y: 208 } }),
        },
      };
    });
    expect(english.upperStations[0]?.pillStyle).toContain("left: 60px; top: 208px");
    expect(
      stations.map(({ label, zone, x, y, powerOrder, glyph }) => ({
        label,
        zone: en.map.zoneNames[zone],
        place: [x, y],
        powerOrder,
        glyph,
      })),
    ).toEqual(expected);
  });
});

describe("the furniture equals the approved design", () => {
  /** What each look stands for in the source. */
  const paints: Record<FurnitureLook, { fill: string; stroke: string }> = {
    wall: { fill: "none", stroke: "#6E7E85" },
    opening: { fill: "#0E1416", stroke: "none" },
    area: { fill: "none", stroke: "#2E3B40" },
    solid: { fill: "#2E3B40", stroke: "none" },
    outline: { fill: "none", stroke: "#4A575C" },
    contour: { fill: "none", stroke: "#2E3B40" },
    rug: { fill: "#141C1F", stroke: "#2E3B40" },
  };

  /** An attribute of the shape, or of the group or drawing around it. */
  const inherited = (shape: Element, name: string) =>
    shape.closest(`[${name}]`)?.getAttribute(name) ?? null;

  const drawings = [...html.matchAll(/<svg class="gl-decor"[\s\S]*?<\/svg>/g)].map(([svg]) => {
    const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
    return [...root.querySelectorAll("rect, circle, path")].map((shape) => {
      const stroke = inherited(shape, "stroke") ?? "none";
      const own = [...shape.attributes].filter(({ name }) => !/^(?:fill|stroke)/.test(name));
      return {
        kind: shape.tagName,
        ...Object.fromEntries(own.map(({ name, value }) => [name, value])),
        fill: inherited(shape, "fill"),
        stroke,
        line: stroke === "none" ? 0 : Number(inherited(shape, "stroke-width") ?? 1),
      };
    });
  });

  it.each([0, 1] as const)("on floor %i, shape by shape in drawing order", (floor) => {
    const ours = furniture[floor].flatMap(({ look, shapes }) =>
      shapes.map(({ kind, ...sizes }) => ({
        kind,
        ...Object.fromEntries(
          Object.entries(sizes).map(([name, value]) => [
            { w: "width", h: "height" }[name] ?? name,
            String(value),
          ]),
        ),
        ...paints[look],
        line: lineWidths[look],
      })),
    );
    expect(drawings).toHaveLength(2);
    expect(ours).toEqual(drawings[floor]);
  });
});
