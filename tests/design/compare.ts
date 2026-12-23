/** Pictures are taken at 2x, so two of their pixels are one CSS pixel. */
export const scale = 2;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Red, green and blue, one byte each, row by row. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface Difference {
  count: number;
  /** 1 where a pixel differs. */
  marks: Uint8Array;
  /** Where the differences lie, in CSS pixels from the corner of the pictures, largest first. */
  boxes: Box[];
}

/**
 * Steps of colour (0 to 255) that pass as the same: gradients and shadows round differently. No
 * higher, because some of the dark fills in the design are only 4 steps apart.
 */
const colourTolerance = 3;
/** Differences closer together than this many picture pixels share a box. */
const cell = 16;

/**
 * Marks the pixels of `one` whose colour does not lie between the colours round the same place in
 * `other`. An edge that is smoothed differently, or lies half a CSS pixel off, passes.
 */
function markOutliers(one: Pixels, other: Pixels, marks: Uint8Array): void {
  const { width, height } = one;
  const isOutlier = (x: number, y: number) => {
    for (let channel = 0; channel < 3; channel++) {
      const index = (y * width + x) * 3 + channel;
      const value = one.data[index] ?? 0;
      if (value === other.data[index]) continue;
      let low = 255;
      let high = 0;
      for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
        for (let column = Math.max(0, x - 1); column <= Math.min(width - 1, x + 1); column++) {
          const near = other.data[(row * width + column) * 3 + channel] ?? 0;
          low = Math.min(low, near);
          high = Math.max(high, near);
        }
      }
      if (value < low - colourTolerance || value > high + colourTolerance) return true;
    }
    return false;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isOutlier(x, y)) marks[y * width + x] = 1;
    }
  }
}

/** Groups marked pixels whose cells touch, and returns a tight box round each group. */
function findBoxes(marks: Uint8Array, width: number): Box[] {
  const columns = Math.ceil(width / cell);
  const cells = new Map<number, { left: number; top: number; right: number; bottom: number }>();
  marks.forEach((mark, index) => {
    if (!mark) return;
    const x = index % width;
    const y = Math.floor(index / width);
    const key = Math.floor(y / cell) * columns + Math.floor(x / cell);
    const edges = cells.get(key) ?? { left: x, top: y, right: x, bottom: y };
    edges.left = Math.min(edges.left, x);
    edges.right = Math.max(edges.right, x);
    edges.bottom = y;
    cells.set(key, edges);
  });

  const boxes: Box[] = [];
  for (const [first, start] of cells) {
    cells.delete(first);
    const group = { ...start };
    const waiting = [first];
    for (let key = waiting.pop(); key !== undefined; key = waiting.pop()) {
      const column = key % columns;
      for (const down of [-1, 0, 1]) {
        for (const across of [-1, 0, 1]) {
          if (column + across < 0 || column + across >= columns) continue;
          const next = key + down * columns + across;
          const edges = cells.get(next);
          if (!edges) continue;
          cells.delete(next);
          waiting.push(next);
          group.left = Math.min(group.left, edges.left);
          group.top = Math.min(group.top, edges.top);
          group.right = Math.max(group.right, edges.right);
          group.bottom = Math.max(group.bottom, edges.bottom);
        }
      }
    }
    boxes.push({
      x: group.left / scale,
      y: group.top / scale,
      w: (group.right + 1 - group.left) / scale,
      h: (group.bottom + 1 - group.top) / scale,
    });
  }
  return boxes.sort((a, b) => b.w * b.h - a.w * a.h);
}

export function compare(design: Pixels, app: Pixels): Difference {
  if (design.width !== app.width || design.height !== app.height) {
    throw new Error(
      `The design is ${design.width} x ${design.height}, the app ${app.width} x ${app.height}.`,
    );
  }
  const marks = new Uint8Array(design.width * design.height);
  // Both ways round: what only the design has, and what only the app has.
  markOutliers(design, app, marks);
  markOutliers(app, design, marks);
  return {
    count: marks.reduce((sum, mark) => sum + mark, 0),
    marks,
    boxes: findBoxes(marks, design.width),
  };
}
