import type { Box } from "./glyphs";

/*
 * What is drawn on a floor but can't be booked, in drawing order. All numbers are pixels from the
 * top left corner of the plate.
 */

export type Shape =
  | ({ kind: "rect" } & Box)
  | { kind: "path"; d: string };

/** How a piece looks. The drawing gives each look its colours. */
export type FurnitureLook = "wall" | "area" | "screen" | "solid" | "outline" | "contour" | "rug";

/** Width of the line in pixels. At 0 the shape is only filled. */
export const lineWidths: Readonly<Record<FurnitureLook, number>> = {
  wall: 2,
  area: 1,
  screen: 0,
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
const path = (d: string): Shape => ({ kind: "path", d });

/** A café table with a chair on each side: above, below, left and right. */
const table = (x: number, y: number): Shape[] => [
  rect(x, y, 30, 30),
  rect(x + 7, y - 10, 16, 6),
  rect(x + 7, y + 34, 16, 6),
  rect(x - 10, y + 7, 6, 16),
  rect(x + 34, y + 7, 6, 16),
];

const outerWall: Furniture = { name: "outer wall", look: "wall", shapes: [rect(1, 1, 356, 678)] };

const ground: readonly Furniture[] = [
  outerWall,
  { name: "café", look: "area", shapes: [rect(8.5, 8.5, 170, 291)] },
  { name: "café TV", look: "screen", shapes: [rect(13, 109, 5, 90)] },
  {
    name: "café tables",
    look: "outline",
    shapes: [41, 139, 237].flatMap((y) => [...table(47, y), ...table(121, y)]),
  },
  {
    name: "room walls",
    look: "wall",
    shapes: [
      path("M8 337 H86 M112 337 H120 M240 337 H246 M272 337 H350"),
      path("M121 338 V672 M239 338 V672"),
    ],
  },
  {
    name: "VIP room desks",
    look: "solid",
    shapes: [rect(54, 362, 16, 290), rect(288, 362, 16, 290)],
  },
];

const upper: readonly Furniture[] = [
  outerWall,
  {
    name: "corridor lines",
    look: "contour",
    shapes: [
      path(
        "M 22 5 C 16 68 30 125 22 193 S 14 317 24 385 S 32 521 22 589 S 16 646 22 675",
      ),
      path(
        "M 44 5 C 38 73 52 131 44 199 S 36 322 46 392 S 54 526 44 594 S 38 648 44 675",
      ),
      path(
        "M 66 5 C 60 77 74 136 66 206 S 58 329 68 399 S 76 530 66 598 S 60 651 66 675",
      ),
    ],
  },
  {
    name: "room walls",
    look: "wall",
    shapes: [path("M92 8 V264 M92 320 V600 M92 656 V672 M96 340 H350")],
  },
  {
    name: "rugs",
    look: "rug",
    shapes: [rect(132.5, 102.5, 150, 160), rect(132.5, 438.5, 150, 160)],
  },
];

/** By floor. */
export const furniture = [ground, upper] as const;
