import type { Locator } from "@playwright/test";

/**
 * Looks for amber on every side of the focus ring and on its 45° line, in a real screenshot.
 * Returns the sides where it is missing.
 */
export async function missingRingSides(element: Locator, cut: number): Promise<string[]> {
  const page = element.page();
  await element.scrollIntoViewIfNeeded();
  const box = await element.boundingBox();
  if (!box) throw new Error("The element is not on the page");
  const margin = 8;
  const clip = {
    x: Math.floor(box.x) - margin,
    y: Math.floor(box.y) - margin,
    width: Math.ceil(box.width) + margin * 2 + 1,
    height: Math.ceil(box.height) + margin * 2 + 1,
  };
  const image = (await page.screenshot({ clip, scale: "css" })).toString("base64");

  const left = box.x - clip.x;
  const top = box.y - clip.y;
  const right = left + box.width;
  const bottom = top + box.height;
  // The ring is 2px wide and starts 2px out, so its middle runs 3px outside the shape.
  const out = 3;
  const along = out * Math.SQRT1_2;
  const points = {
    top: [(left + right) / 2, top - out],
    right: [right + out, (top + bottom) / 2],
    bottom: [(left + right) / 2, bottom + out],
    left: [left - out, (top + bottom) / 2],
    // Three spots, because a broken line can still have amber in one place.
    "cut, upper end": [left + cut * 0.2 - along, bottom - cut * 0.8 + along],
    "cut, middle": [left + cut * 0.5 - along, bottom - cut * 0.5 + along],
    "cut, lower end": [left + cut * 0.8 - along, bottom - cut * 0.2 + along],
  };

  return page.evaluate(
    async ({ image, points }) => {
      const bitmap = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${image}`)).blob(),
      );
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      if (!context) throw new Error("No canvas");
      context.drawImage(bitmap, 0, 0);
      return Object.entries(points)
        .filter(([, [x = 0, y = 0]]) => {
          // Edges can fall between pixels: one amber neighbour is enough.
          const { data } = context.getImageData(Math.floor(x) - 1, Math.floor(y) - 1, 3, 3);
          for (let i = 0; i < data.length; i += 4) {
            const [red = 0, green = 0, blue = 0] = data.slice(i, i + 3);
            if (red > 170 && green > 110 && blue < 60) return false;
          }
          return true;
        })
        .map(([side]) => side);
    },
    { image, points },
  );
}
