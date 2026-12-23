/*
 * A station seen from above, as the canvas draws it: a screen and the seat that faces it. All
 * numbers are pixels from the top left corner of the station's own box.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  w: number;
  h: number;
}

export interface Glyph {
  w: number;
  h: number;
  screen: Box;
  /** Only PCs stand on a desk. */
  desk: Box | null;
  /** The back and the two arms of a chair or sofa. A room has its couch instead. */
  frame: readonly Box[];
  /** Corner points for an SVG polygon. */
  seat: string;
  /** The light from the screen to the seat, also corner points. */
  beam: string;
  /** Top middle of the label. */
  number: Point;
  /** The steering wheel, as an SVG path. */
  wheel?: string;
  /** Only a VIP PS5 room has these. */
  room?: {
    /** SVG paths: the couch round the seats, the lines between them, the bean bag and its fold. */
    couch: string;
    seams: string;
    bean: string;
    beanFold: string;
    /** Top middle of the tag of an occupied room. */
    statusTag: Point;
  };
}

const pcSize = { w: 44, h: 40 };

const pcScreenLeft = {
  ...pcSize,
  screen: { x: 2, y: 6, w: 4, h: 28 },
  desk: { x: 6, y: 3, w: 8, h: 34 },
  frame: [
    { x: 38, y: 6, w: 4, h: 28 },
    { x: 20, y: 4, w: 14, h: 3 },
    { x: 20, y: 33, w: 14, h: 3 },
  ],
  beam: "6,6 17,1 17,39 6,34",
  number: { x: 27, y: 12 },
};

const pcScreenRight = {
  ...pcSize,
  screen: { x: 38, y: 6, w: 4, h: 28 },
  desk: { x: 30, y: 3, w: 8, h: 34 },
  frame: [
    { x: 2, y: 6, w: 4, h: 28 },
    { x: 10, y: 4, w: 14, h: 3 },
    { x: 10, y: 33, w: 14, h: 3 },
  ],
  beam: "38,6 27,1 27,39 38,34",
  number: { x: 17, y: 12 },
};

/** Left and right say on which side the screen is. */
export const pcLeft: Glyph = { ...pcScreenLeft, seat: "16 8 38 8 38 32 16 32" };
export const pcRight: Glyph = { ...pcScreenRight, seat: "6 8 28 8 28 32 6 32" };

/** VIP chairs have the brand's cut at the bottom left. */
export const pcVipLeft: Glyph = { ...pcScreenLeft, seat: "16 8 38 8 38 32 21 32 16 27" };
export const pcVipRight: Glyph = { ...pcScreenRight, seat: "6 8 28 8 28 32 11 32 6 27" };

export const sofaLeft: Glyph = {
  w: 48,
  h: 50,
  screen: { x: 0, y: 9, w: 4, h: 32 },
  desk: null,
  frame: [
    { x: 40, y: 4, w: 8, h: 42 },
    { x: 12, y: 4, w: 28, h: 7 },
    { x: 12, y: 39, w: 28, h: 7 },
  ],
  seat: "12,11 40,11 40,39 12,39",
  beam: "4,10 12,11 12,39 4,40",
  number: { x: 26, y: 17 },
};

export const sofaRight: Glyph = {
  w: 48,
  h: 50,
  screen: { x: 44, y: 9, w: 4, h: 32 },
  desk: null,
  frame: [
    { x: 0, y: 4, w: 8, h: 42 },
    { x: 8, y: 4, w: 28, h: 7 },
    { x: 8, y: 39, w: 28, h: 7 },
  ],
  seat: "8,11 36,11 36,39 8,39",
  beam: "44,10 36,11 36,39 44,40",
  number: { x: 22, y: 17 },
};

/** Seat, steering wheel, then the TV: the player faces right. */
export const racing: Glyph = {
  w: 68,
  h: 46,
  screen: { x: 64, y: 3, w: 4, h: 40 },
  desk: null,
  frame: [
    { x: 0, y: 8, w: 5, h: 30 },
    { x: 9, y: 4, w: 18, h: 4 },
    { x: 9, y: 38, w: 18, h: 4 },
  ],
  seat: "6,10.5 31,10.5 31,35.5 6,35.5",
  beam: "64,4 31,11 31,35 64,42",
  number: { x: 18.5, y: 15 },
  wheel: "M37 23a7 7 0 1 0 14 0a7 7 0 1 0-14 0M44 16v14M44 23h-7",
};

/** A whole VIP PS5 room: TV on the left wall, one couch along the other three, a bean bag between. */
export const room: Glyph = {
  w: 246,
  h: 296,
  screen: { x: 0, y: 92, w: 6, h: 112 },
  desk: null,
  frame: [],
  seat: "82,10 236,10 236,286 89,286 82,279 82,250 200,250 200,46 82,46",
  beam: "6,92 200,58 200,238 6,204",
  number: { x: 218, y: 140 },
  room: {
    couch: "M74 0H246V296H74V250H200V46H74Z",
    seams: "M141 11V45M200 11V46H235M201 114H235M201 182H235M235 250H200V285M141 251V285",
    bean: "M112 128c13 0 21 8 21 20s-8 20-21 20c-12 0-19-8-19-20s7-20 19-20z",
    beanFold: "M121 137c5 6 5 16 0 22",
    statusTag: { x: 105, y: 188 },
  },
};
