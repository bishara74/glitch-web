import sharp from "sharp";
import { type Box, type Difference, type Pixels, scale } from "./compare";

export const designFolder = "docs/design/screens";
export const mapFolder = "docs/design/map";
export const outputFolder = "design-compare";

const marker = [255, 0, 200] as const;
const gap = 24;

/** The approved picture with this name: those of whole screens begin with the device. */
export function designFile(name: string): string {
  return `${/^(?:phone|desktop)-/.test(name) ? designFolder : mapFolder}/${name}.png`;
}

/** Reads a PNG, or only a part of it given in CSS pixels. */
export async function readPicture(file: string | Buffer, crop?: Box): Promise<Pixels> {
  const picture = sharp(file).removeAlpha().toColourspace("srgb");
  if (crop) {
    picture.extract({
      left: Math.round(crop.x * scale),
      top: Math.round(crop.y * scale),
      width: Math.round(crop.w * scale),
      height: Math.round(crop.h * scale),
    });
  }
  const { data, info } = await picture.raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

/** The app's picture, darkened, with every differing pixel and a frame round each group. */
function drawDifferences(app: Pixels, { marks, boxes }: Difference): Pixels {
  const { width, height } = app;
  const data = app.data.map((value) => value * 0.4);
  const paint = (x: number, y: number) => {
    if (x >= 0 && x < width && y >= 0 && y < height) data.set(marker, (y * width + x) * 3);
  };
  marks.forEach((mark, index) => {
    if (mark) paint(index % width, Math.floor(index / width));
  });
  for (const box of boxes) {
    const [left, top] = [box.x * scale - 6, box.y * scale - 6];
    const [right, bottom] = [left + box.w * scale + 11, top + box.h * scale + 11];
    for (let x = left; x <= right; x++) [top, bottom].forEach((y) => paint(x, y));
    for (let y = top; y <= bottom; y++) [left, right].forEach((x) => paint(x, y));
  }
  return { width, height, data };
}

/** Design left, app right, then the differences: beside them, or below when the picture is wide. */
export async function writeComparison(
  file: string,
  design: Pixels,
  app: Pixels,
  difference: Difference,
): Promise<void> {
  const { width, height } = design;
  const isWide = width > height;
  const place = (pixels: Pixels, column: number, row: number) => ({
    input: Buffer.from(pixels.data),
    raw: { width, height, channels: 3 as const },
    left: column * (width + gap),
    top: row * (height + gap),
  });
  const marked = drawDifferences(app, difference);
  await sharp({
    create: {
      width: (width + gap) * (isWide ? 2 : 3) - gap,
      height: (height + gap) * (isWide ? 2 : 1) - gap,
      channels: 3,
      background: "#808080",
    },
  })
    .composite([
      place(design, 0, 0),
      place(app, 1, 0),
      isWide ? place(marked, 0, 1) : place(marked, 2, 0),
    ])
    .png()
    .toFile(file);
}
