import { plates, world, type Zone } from "./geometry";

/** The whole center, one floor, or the zones that the filters light. */
export type MapView = "center" | "lit" | Zone["floor"];

export interface Size {
  w: number;
  h: number;
}

/** Where the world's corner lies in the window, and how large the world is drawn. */
export interface Camera {
  x: number;
  y: number;
  scale: number;
}

/** Room left for the floor buttons under a single floor. */
const buttonRoom = 56;
const roundLitZones = 10;
const largestScale = 1.7;

export function cameraFor(view: MapView, lit: readonly Zone[], size: Size): Camera {
  if (view === "lit" && lit.length > 0) {
    const left = Math.min(...lit.map(({ floor, x }) => plates[floor].x + x)) - roundLitZones;
    const top = Math.min(...lit.map(({ floor, y }) => plates[floor].y + y)) - roundLitZones;
    const right =
      Math.max(...lit.map(({ floor, x, w }) => plates[floor].x + x + w)) + roundLitZones;
    const bottom =
      Math.max(...lit.map(({ floor, y, h }) => plates[floor].y + y + h)) + roundLitZones;
    return fit({ x: left, y: top, w: right - left, h: bottom - top }, size, largestScale);
  }
  if (view === 0 || view === 1) {
    const { label, w } = plates[view];
    return fit({ ...label, w, h: world.h }, { w: size.w, h: size.h - buttonRoom });
  }
  return fit({ x: 0, y: 0, ...world }, size);
}

/** Shows this part of the world as large as it goes, in the middle of the window. */
function fit(part: { x: number; y: number } & Size, size: Size, largest = Infinity): Camera {
  const scale = Math.min(size.w / part.w, size.h / part.h, largest);
  return {
    x: (size.w - part.w * scale) / 2 - part.x * scale,
    y: (size.h - part.h * scale) / 2 - part.y * scale,
    scale,
  };
}
