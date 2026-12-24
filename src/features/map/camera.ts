import type { Floor } from "./choices";
import { plates, world, type Zone } from "./geometry";
import type { MapFilter } from "./looks";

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

/** From this width on, stations are large enough to press while the whole center shows. */
export const roomyWidth = 600;
/** Height of the floor and day buttons, which lie over the foot of a phone's map. */
const buttonRoom = 56;
const roundLitZones = 10;
const largestScale = 1.7;

/** Where the camera goes. A desktop shows the whole center always: there is room to press. */
export function viewFor({ device, tier }: MapFilter, floor: Floor, size: Size): MapView {
  if (size.w >= roomyWidth || floor === "all") return "center";
  if (floor !== null) return floor;
  return device === null && tier === null ? "center" : "lit";
}

export function cameraFor(view: MapView, lit: readonly Zone[], size: Size): Camera {
  if (view === "lit" && lit.length > 0) {
    const left = Math.min(...lit.map(({ floor, x }) => plates[floor].x + x)) - roundLitZones;
    const top = Math.min(...lit.map(({ floor, y }) => plates[floor].y + y)) - roundLitZones;
    const right =
      Math.max(...lit.map(({ floor, x, w }) => plates[floor].x + x + w)) + roundLitZones;
    const bottom =
      Math.max(...lit.map(({ floor, y, h }) => plates[floor].y + y + h)) + roundLitZones;
    const part = { x: left, y: top, w: right - left, h: bottom - top };
    const camera = fit(part, size, largestScale);
    const reachesButtons = size.w < roomyWidth && part.h * camera.scale > size.h - buttonRoom;
    return reachesButtons ? fit(part, aboveButtons(size), largestScale) : camera;
  }
  if (view === 0 || view === 1) {
    const { label, w } = plates[view];
    return fit({ ...label, w, h: world.h }, aboveButtons(size));
  }
  return fit({ x: 0, y: 0, ...world }, size);
}

/** Whether the whole of a zone is inside the window. */
export function isInView({ floor, x, y, w, h }: Zone, camera: Camera, size: Size): boolean {
  const left = camera.x + (plates[floor].x + x) * camera.scale;
  const top = camera.y + (plates[floor].y + y) * camera.scale;
  // Half a pixel for the camera's rounding.
  const fits = (from: number, length: number, room: number) =>
    from >= -0.5 && from + length * camera.scale <= room + 0.5;
  return fits(left, w, size.w) && fits(top, h, size.h);
}

function aboveButtons({ w, h }: Size): Size {
  return { w, h: h - buttonRoom };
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
