import type { Box } from "./glyphs";

/*
 * What is drawn on a floor but can't be booked, in drawing order. All numbers are pixels from the
 * top left corner of the plate.
 */

export type Shape =
  | ({ kind: "rect" } & Box)
  | { kind: "circle"; cx: number; cy: number; r: number }
  | { kind: "path"; d: string };

/** How a piece looks. The drawing gives each look its colours. */
export type FurnitureLook = "wall" | "opening" | "area" | "solid" | "outline" | "contour" | "rug";

/** Width of the line in pixels. At 0 the shape is only filled. */
export const lineWidths: Readonly<Record<FurnitureLook, number>> = {
  wall: 2,
  opening: 0,
  area: 1,
  solid: 0,
  outline: 1.5,
  contour: 1.5,
  rug: 1,
};

export interface Furniture {
  name: string;
  look: FurnitureLook;
  shapes: readonly Shape[];
}

const rect = (x: number, y: number, w: number, h: number): Shape => ({ kind: "rect", x, y, w, h });
const circle = (cx: number, cy: number, r: number): Shape => ({ kind: "circle", cx, cy, r });
const path = (d: string): Shape => ({ kind: "path", d });

/** A café table with a chair above and below it. */
const table = (x: number, y: number): Shape[] => [
  rect(x, y, 38, 26),
  rect(x + 10, y - 10, 18, 6),
  rect(x + 10, y + 30, 18, 6),
];

const outerWall: Furniture = { name: "outer wall", look: "wall", shapes: [rect(1, 1, 356, 598)] };

const ground: readonly Furniture[] = [
  outerWall,
  { name: "entrance", look: "opening", shapes: [rect(352, 196, 8, 36)] },
  { name: "bar area", look: "area", shapes: [rect(8.5, 8.5, 170, 170)] },
  { name: "bar", look: "solid", shapes: [rect(18, 18, 150, 14), rect(18, 18, 14, 40)] },
  {
    name: "bar stools",
    look: "outline",
    shapes: [48, 70, 92, 114, 136, 158].map((x) => circle(x, 44, 5.5)),
  },
  {
    name: "tables",
    look: "outline",
    shapes: [...table(34, 82), ...table(110, 82), ...table(34, 138), ...table(110, 138)],
  },
  {
    name: "lounge",
    look: "outline",
    shapes: [
      path("M112 196 h10 v44 h-10 z M122 200 h22 v36 h-22"),
      path("M246 196 h-10 v44 h10 z M236 200 h-22 v36 h22"),
      circle(179, 218, 11),
    ],
  },
  {
    name: "room walls",
    look: "wall",
    shapes: [
      path("M8 257 H86 M112 257 H120 M240 257 H246 M272 257 H350"),
      path("M121 258 V592 M239 258 V592"),
    ],
  },
  {
    name: "VIP room desks",
    look: "solid",
    shapes: [rect(54, 282, 16, 290), rect(288, 282, 16, 290)],
  },
];

const upper: readonly Furniture[] = [
  outerWall,
  {
    name: "corridor lines",
    look: "contour",
    shapes: [
      path("M22 4 C16 60 30 110 22 170 S14 280 24 340 S32 460 22 520 S16 570 22 596"),
      path("M44 4 C38 64 52 116 44 176 S36 284 46 346 S54 464 44 524 S38 572 44 596"),
      path("M66 4 C60 68 74 120 66 182 S58 290 68 352 S76 468 66 528 S60 574 66 596"),
    ],
  },
  {
    name: "room walls",
    look: "wall",
    shapes: [path("M92 8 V200 M92 256 V496 M92 552 V592 M96 300 H350")],
  },
  {
    name: "rugs",
    look: "rug",
    shapes: [rect(155.5, 130.5, 136, 100), rect(155.5, 426.5, 136, 100)],
  },
  {
    name: "side tables",
    look: "outline",
    shapes: [rect(292, 172, 16, 16), rect(292, 468, 16, 16)],
  },
];

/** By floor. */
export const furniture = [ground, upper] as const;
