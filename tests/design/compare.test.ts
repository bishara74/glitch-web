// @vitest-environment node
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { locales } from "@/i18n/locales";
import { type Box, compare, type Pixels } from "./compare";
import { designFolder, readPicture } from "./pictures";
import { screens } from "./screens";

/** Both floors of the map, with 41 numbers, thin lines and hatches. */
const map: Box = { x: 16, y: 310, w: 358, h: 310 };
const night = [0x0e, 0x14, 0x16];
const line = [0x2e, 0x3b, 0x40];

let design: Pixels;
beforeAll(async () => {
  design = await readPicture(`${designFolder}/phone-en-01-map-whole-center.png`, map);
});

/** A copy with the part inside `box` (CSS pixels) painted in one colour. */
function painted(source: Pixels, box: Box, colour: number[]): Pixels {
  const data = source.data.slice();
  for (let y = box.y * 2; y < (box.y + box.h) * 2; y++) {
    for (let x = box.x * 2; x < (box.x + box.w) * 2; x++) {
      data.set(colour, (y * source.width + x) * 3);
    }
  }
  return { ...source, data };
}

const empty: Pixels = { width: 200, height: 120, data: new Uint8Array(200 * 120 * 3) };
const page = painted(empty, { x: 0, y: 0, w: 100, h: 60 }, night);

describe("comparing two pictures", () => {
  it("finds nothing between identical pictures", () => {
    expect(compare(design, { ...design, data: design.data.slice() })).toMatchObject({
      count: 0,
      boxes: [],
    });
  });

  it.each([
    ["right", 3, 0],
    ["down", 0, 3],
  ])("reports the map 3px further %s", async (_, right, down) => {
    const shifted = await readPicture(`${designFolder}/phone-en-01-map-whole-center.png`, {
      ...map,
      x: map.x - right,
      y: map.y - down,
    });
    const { count, boxes } = compare(design, shifted);
    expect(count).toBeGreaterThan(10_000);
    const largest = boxes[0];
    expect(largest?.w).toBeGreaterThan(150);
    expect(largest?.h).toBeGreaterThan(250);
  });

  it("gives the box of one button that moved by 3px, in CSS pixels", () => {
    const before = painted(page, { x: 20, y: 10, w: 40, h: 20 }, line);
    const after = painted(page, { x: 23, y: 10, w: 40, h: 20 }, line);
    // Where its start was uncovered, and where its end now covers the page.
    expect(compare(before, after).boxes).toEqual([
      { x: 20, y: 10, w: 3, h: 20 },
      { x: 60, y: 10, w: 3, h: 20 },
    ]);
  });

  it("reports a thin line that only one of them has, whichever it is", () => {
    const box = { x: 10, y: 30, w: 50, h: 0.5 };
    const lined = painted(page, box, line);
    expect(compare(page, lined).boxes).toEqual([box]);
    expect(compare(lined, page).boxes).toEqual([box]);
  });

  it("reports two dark greys that are hard to tell apart by eye", () => {
    const box = { x: 20, y: 10, w: 40, h: 20 };
    const rug = painted(page, box, [0x14, 0x1c, 0x1f]);
    expect(compare(page, rug)).toMatchObject({ count: 80 * 40, boxes: [box] });
  });

  it("lets smoothed edges and rounding pass", () => {
    const button = { x: 20, y: 10, w: 40, h: 20 };
    const sharpEdge = painted(page, button, line);
    const halfTone = night.map((value, index) => (value + (line[index] ?? 0)) / 2);
    const smooth = painted(sharpEdge, { ...button, x: 59.5, w: 0.5 }, halfTone);
    const rounded = { ...smooth, data: smooth.data.map((value) => value + 2) };
    expect(compare(sharpEdge, rounded).count).toBe(0);
  });

  it("refuses pictures of different sizes", () => {
    expect(() => compare(page, design)).toThrow("The design is 200 x 120, the app 716 x 620.");
  });
});

it("every screen in the list has its picture in both languages", () => {
  const files = screens.flatMap(({ picture }) =>
    locales.map((locale) => `${designFolder}/${picture.replace("*", locale)}.png`),
  );
  expect(files.filter((file) => !existsSync(file))).toEqual([]);
});
