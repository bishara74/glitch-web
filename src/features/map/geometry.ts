import {
  pcLeft,
  pcRight,
  pcVipLeft,
  pcVipRight,
  racing,
  room,
  sofaLeft,
  sofaRight,
  type Box,
  type Glyph,
} from "./glyphs";

/*
 * The floor map as data, with the canvas's numbers (docs/design/Map.dc.html). Always left to right,
 * like the building. Ids are those of supabase/seed.sql; names are in messages, map.zoneNames.
 */

export const world = { w: 756, h: 708 } as const;

/** The two floors, by number. The label is as wide as its plate. */
export const plates = [
  { x: 0, y: 28, w: 358, h: 680, label: { x: 0, y: 0 } },
  { x: 398, y: 28, w: 358, h: 680, label: { x: 398, y: 0 } },
] as const;

interface ZoneShape extends Box {
  id: string;
  device: "pc" | "ps5" | "race";
  tier: "regular" | "vip";
  floor: 0 | 1;
}

const zoneData = [
  { id: "ps5-regular", device: "ps5", tier: "regular", floor: 0, x: 186, y: 8, w: 164, h: 214 },
  { id: "racing", device: "race", tier: "regular", floor: 0, x: 218, y: 236, w: 132, h: 64 },
  { id: "pc-vip-1", device: "pc", tier: "vip", floor: 0, x: 8, y: 342, w: 108, h: 330 },
  { id: "pc-regular", device: "pc", tier: "regular", floor: 0, x: 124, y: 342, w: 110, h: 330 },
  { id: "pc-vip-2", device: "pc", tier: "vip", floor: 0, x: 242, y: 342, w: 108, h: 330 },
  { id: "ps5-vip-1", device: "ps5", tier: "vip", floor: 1, x: 96, y: 8, w: 254, h: 328 },
  { id: "ps5-vip-2", device: "ps5", tier: "vip", floor: 1, x: 96, y: 344, w: 254, h: 328 },
] as const satisfies readonly ZoneShape[];

export type ZoneId = (typeof zoneData)[number]["id"];

/** x and y count from the corner of the zone's plate. */
export interface Zone extends ZoneShape {
  id: ZoneId;
}

export const zones: readonly Zone[] = zoneData;

interface StationShape {
  id: string;
  label: string;
  zone: ZoneId;
  x: number;
  y: number;
  glyph: Glyph;
  powerOrder: number;
}

/** In the canvas's order, which is also the order of the Tab key. */
const stationData = [
  { id: "pc-01", label: "01", zone: "pc-regular", x: 126, y: 358, glyph: pcLeft, powerOrder: 0 },
  { id: "pc-08", label: "08", zone: "pc-regular", x: 188, y: 358, glyph: pcRight, powerOrder: 1 },
  { id: "pc-02", label: "02", zone: "pc-regular", x: 126, y: 402, glyph: pcLeft, powerOrder: 2 },
  { id: "pc-09", label: "09", zone: "pc-regular", x: 188, y: 402, glyph: pcRight, powerOrder: 3 },
  { id: "pc-03", label: "03", zone: "pc-regular", x: 126, y: 446, glyph: pcLeft, powerOrder: 4 },
  { id: "pc-10", label: "10", zone: "pc-regular", x: 188, y: 446, glyph: pcRight, powerOrder: 5 },
  { id: "pc-04", label: "04", zone: "pc-regular", x: 126, y: 490, glyph: pcLeft, powerOrder: 6 },
  { id: "pc-11", label: "11", zone: "pc-regular", x: 188, y: 490, glyph: pcRight, powerOrder: 7 },
  { id: "pc-05", label: "05", zone: "pc-regular", x: 126, y: 534, glyph: pcLeft, powerOrder: 8 },
  { id: "pc-12", label: "12", zone: "pc-regular", x: 188, y: 534, glyph: pcRight, powerOrder: 9 },
  { id: "pc-06", label: "06", zone: "pc-regular", x: 126, y: 578, glyph: pcLeft, powerOrder: 10 },
  { id: "pc-13", label: "13", zone: "pc-regular", x: 188, y: 578, glyph: pcRight, powerOrder: 11 },
  { id: "pc-07", label: "07", zone: "pc-regular", x: 126, y: 622, glyph: pcLeft, powerOrder: 12 },
  { id: "pc-14", label: "14", zone: "pc-regular", x: 188, y: 622, glyph: pcRight, powerOrder: 13 },
  { id: "pc-15", label: "15", zone: "pc-vip-1", x: 10, y: 366, glyph: pcVipRight, powerOrder: 0 },
  { id: "pc-20", label: "20", zone: "pc-vip-1", x: 70, y: 366, glyph: pcVipLeft, powerOrder: 1 },
  { id: "pc-25", label: "25", zone: "pc-vip-2", x: 244, y: 366, glyph: pcVipRight, powerOrder: 0 },
  { id: "pc-30", label: "30", zone: "pc-vip-2", x: 304, y: 366, glyph: pcVipLeft, powerOrder: 1 },
  { id: "pc-16", label: "16", zone: "pc-vip-1", x: 10, y: 426, glyph: pcVipRight, powerOrder: 2 },
  { id: "pc-21", label: "21", zone: "pc-vip-1", x: 70, y: 426, glyph: pcVipLeft, powerOrder: 3 },
  { id: "pc-26", label: "26", zone: "pc-vip-2", x: 244, y: 426, glyph: pcVipRight, powerOrder: 2 },
  { id: "pc-31", label: "31", zone: "pc-vip-2", x: 304, y: 426, glyph: pcVipLeft, powerOrder: 3 },
  { id: "pc-17", label: "17", zone: "pc-vip-1", x: 10, y: 486, glyph: pcVipRight, powerOrder: 4 },
  { id: "pc-22", label: "22", zone: "pc-vip-1", x: 70, y: 486, glyph: pcVipLeft, powerOrder: 5 },
  { id: "pc-27", label: "27", zone: "pc-vip-2", x: 244, y: 486, glyph: pcVipRight, powerOrder: 4 },
  { id: "pc-32", label: "32", zone: "pc-vip-2", x: 304, y: 486, glyph: pcVipLeft, powerOrder: 5 },
  { id: "pc-18", label: "18", zone: "pc-vip-1", x: 10, y: 546, glyph: pcVipRight, powerOrder: 6 },
  { id: "pc-23", label: "23", zone: "pc-vip-1", x: 70, y: 546, glyph: pcVipLeft, powerOrder: 7 },
  { id: "pc-28", label: "28", zone: "pc-vip-2", x: 244, y: 546, glyph: pcVipRight, powerOrder: 6 },
  { id: "pc-33", label: "33", zone: "pc-vip-2", x: 304, y: 546, glyph: pcVipLeft, powerOrder: 7 },
  { id: "pc-19", label: "19", zone: "pc-vip-1", x: 10, y: 606, glyph: pcVipRight, powerOrder: 8 },
  { id: "pc-24", label: "24", zone: "pc-vip-1", x: 70, y: 606, glyph: pcVipLeft, powerOrder: 9 },
  { id: "pc-29", label: "29", zone: "pc-vip-2", x: 244, y: 606, glyph: pcVipRight, powerOrder: 8 },
  { id: "pc-34", label: "34", zone: "pc-vip-2", x: 304, y: 606, glyph: pcVipLeft, powerOrder: 9 },
  { id: "ps-1", label: "P1", zone: "ps5-regular", x: 192, y: 32, glyph: sofaLeft, powerOrder: 0 },
  { id: "ps-2", label: "P2", zone: "ps5-regular", x: 192, y: 98, glyph: sofaLeft, powerOrder: 1 },
  { id: "ps-3", label: "P3", zone: "ps5-regular", x: 297, y: 32, glyph: sofaRight, powerOrder: 2 },
  { id: "ps-4", label: "P4", zone: "ps5-regular", x: 297, y: 98, glyph: sofaRight, powerOrder: 3 },
  { id: "ps-5", label: "P5", zone: "ps5-regular", x: 297, y: 164, glyph: sofaRight, powerOrder: 4 },
  { id: "race-1", label: "R1", zone: "racing", x: 277, y: 245, glyph: racing, powerOrder: 0 },
  { id: "ps-6", label: "P6", zone: "ps5-vip-1", x: 100, y: 34, glyph: room, powerOrder: 0 },
  { id: "ps-7", label: "P7", zone: "ps5-vip-2", x: 100, y: 370, glyph: room, powerOrder: 0 },
] as const satisfies readonly StationShape[];

export type StationId = (typeof stationData)[number]["id"];

/** x and y count from the corner of the plate; the glyph gives the width and height. */
export interface Station extends StationShape {
  id: StationId;
}

export const stations: readonly Station[] = stationData;

export function isStationId(value: string): value is StationId {
  return stations.some(({ id }) => id === value);
}

export function stationByLabel(label: string): Station | undefined {
  return stations.find((station) => station.label === label);
}

/** The four corner brackets round a lit VIP zone, 5px outside it, with the cut at the bottom left. */
export function bracketPath({ w, h }: Pick<Box, "w" | "h">): string {
  return [
    "M-5 13 V-5 H13",
    `M${w - 13} -5 H${w + 5} V13`,
    `M${w + 5} ${h - 13} V${h + 5} H${w - 13}`,
    `M13 ${h + 5} H3 L-5 ${h - 3} V${h - 13}`,
  ].join(" ");
}
