/** 6px for chips and filters, 10px for main buttons, 16px for sheets and panels. */
export type CutSize = "sm" | "md" | "lg";

/**
 * Classes for the 45° cut, always bottom-left in both languages. The amber focus ring comes with
 * it and follows the cut, so never add a clip-path by hand.
 *
 * Put it on the element that takes focus. Inputs are plain rectangles. For a cut box with
 * controls inside, such as the filters, pass `ring: "within"`.
 *
 * Draw its edge with `inset-ring`, never `border`, and put `overflow-hidden` on an element inside:
 * both break the ring's diagonal.
 */
export function cut(size: CutSize, { ring = "self" }: { ring?: "self" | "within" } = {}): string {
  return ring === "within" ? `cut cut-${size} cut-ring-within` : `cut cut-${size}`;
}
