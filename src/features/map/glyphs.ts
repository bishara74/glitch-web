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
  back: Box;
  armA: Box;
  armB: Box;
  /** Corner points for an SVG polygon. */
  seat: string;
  /** The light from the screen to the seat, also corner points. */
  beam: string;
  /** Top middle of the label. */
  number: Point;
  /** Top middle of the tag under the sofa of an occupied room. */
  statusTag?: Point;
}

const pcSize = { w: 44, h: 40 };

const pcScreenLeft = {
  ...pcSize,
  screen: { x: 2, y: 6, w: 4, h: 28 },
  desk: { x: 6, y: 3, w: 8, h: 34 },
  back: { x: 38, y: 6, w: 4, h: 28 },
  armA: { x: 20, y: 4, w: 14, h: 3 },
  armB: { x: 20, y: 33, w: 14, h: 3 },
  beam: "6,6 17,1 17,39 6,34",
  number: { x: 27, y: 12 },
};

const pcScreenRight = {
  ...pcSize,
  screen: { x: 38, y: 6, w: 4, h: 28 },
  desk: { x: 30, y: 3, w: 8, h: 34 },
  back: { x: 2, y: 6, w: 4, h: 28 },
  armA: { x: 10, y: 4, w: 14, h: 3 },
  armB: { x: 10, y: 33, w: 14, h: 3 },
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
  back: { x: 40, y: 4, w: 8, h: 42 },
  armA: { x: 12, y: 4, w: 28, h: 7 },
  armB: { x: 12, y: 39, w: 28, h: 7 },
  seat: "12,11 40,11 40,39 12,39",
  beam: "4,10 12,11 12,39 4,40",
  number: { x: 26, y: 17 },
};

export const sofaRight: Glyph = {
  w: 48,
  h: 50,
  screen: { x: 44, y: 9, w: 4, h: 32 },
  desk: null,
  back: { x: 0, y: 4, w: 8, h: 42 },
  armA: { x: 8, y: 4, w: 28, h: 7 },
  armB: { x: 8, y: 39, w: 28, h: 7 },
  seat: "8,11 36,11 36,39 8,39",
  beam: "44,10 36,11 36,39 44,40",
  number: { x: 22, y: 17 },
};

/** A whole VIP PS5 room: the wide TV on the top wall and the large sofa facing it. */
export const room: Glyph = {
  w: 120,
  h: 196,
  screen: { x: 15, y: 0, w: 90, h: 6 },
  desk: null,
  back: { x: 4, y: 182, w: 112, h: 14 },
  armA: { x: 4, y: 136, w: 14, h: 60 },
  armB: { x: 102, y: 136, w: 14, h: 60 },
  seat: "18,136 102,136 102,182 25,182 18,175",
  beam: "15,6 105,6 102,136 18,136",
  number: { x: 60, y: 150 },
  statusTag: { x: 60, y: 208 },
};
