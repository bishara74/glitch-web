import type { Page } from "@playwright/test";

/** Doubles the reader's text size, as a phone's settings do. */
export async function doubleText(page: Page): Promise<void> {
  await page.addStyleTag({ content: "html { font-size: 200% }" });
}

/**
 * Text a sighted reader would lose: cut off by a box or the screen edge, or printed over other
 * text. Empty when all is well. Text inside a scrolling box counts as readable.
 *
 * Give it the layer that is open (`root`): what lies under a sheet or dialog overlaps on purpose.
 */
export async function lostText(page: Page, root = "body"): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate((selector) => {
    interface Line {
      node: Text;
      text: string;
      left: number;
      right: number;
      top: number;
      bottom: number;
    }

    const start = document.querySelector(selector);
    if (!start) throw new Error(`Nothing on the page matches ${selector}`);

    // An element with `display: contents` has no box, so ask the first one round it that has.
    const isShown = (element: Element) => {
      let box: Element | null = element;
      while (box && getComputedStyle(box).display === "contents") box = box.parentElement;
      const shown = box?.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      return Boolean(shown) && getComputedStyle(element).visibility === "visible";
    };

    // A tiny box hides its text only when it clips. A 0×0 pin for a map label does not, and
    // `display: contents` has no box at all.
    const hidesTiny = (box: Element) => {
      const { width, height } = box.getBoundingClientRect();
      if (width > 1 && height > 1) return false;
      const { display, overflowX, overflowY, clipPath } = getComputedStyle(box);
      if (display === "contents") return false;
      return clipPath !== "none" || overflowX !== "visible" || overflowY !== "visible";
    };

    // Text for screen readers only sits in a clipping 1px box.
    const forScreenReaders = (element: Element) => {
      for (let box: Element | null = element; box; box = box.parentElement) {
        const { width, height } = box.getBoundingClientRect();
        if (width <= 1 && height <= 1 && hidesTiny(box)) return true;
      }
      return false;
    };

    // What a scrolling box leaves in view of a line. Boxes that hold both lines move them together.
    const inView = (line: Line, other: Line): Line => {
      const seen = { ...line };
      for (let box = line.node.parentElement; box; box = box.parentElement) {
        if (box.contains(other.node)) break;
        if (!/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
        const area = box.getBoundingClientRect();
        seen.top = Math.max(seen.top, area.top);
        seen.bottom = Math.min(seen.bottom, area.bottom);
        seen.left = Math.max(seen.left, area.left);
        seen.right = Math.min(seen.right, area.right);
      }
      return seen;
    };

    const lines: Line[] = [];
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!(node instanceof Text) || !node.data.trim() || !parent) continue;
      if (parent.closest("script, style, noscript")) continue;
      if (!isShown(parent)) continue;
      if (forScreenReaders(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) {
        // A line's box holds room above and below the letters; keep the band they fill.
        const inset = box.height / 4;
        const line = {
          node,
          text: node.data.trim().slice(0, 40),
          left: box.left,
          right: box.right,
        };
        if (box.width > 1)
          lines.push({ ...line, top: box.top + inset, bottom: box.bottom - inset });
      }
    }

    const problems = new Set<string>();
    const screen = document.documentElement.clientWidth;

    for (const line of lines) {
      if (line.left < -1 || line.right > screen + 1) problems.add(`off the screen: ${line.text}`);
      for (let box = line.node.parentElement; box; box = box.parentElement) {
        const style = getComputedStyle(box);
        const area = box.getBoundingClientRect();
        if (style.display === "contents") continue;
        // Folded away on purpose.
        if (hidesTiny(box)) break;
        if (/auto|scroll/.test(style.overflow)) break;
        if (box === document.body || box === document.documentElement) break;
        if (style.overflow === "visible" && style.clipPath === "none") continue;
        const outside =
          line.left < area.left - 1 ||
          line.right > area.right + 1 ||
          line.top < area.top - 1 ||
          line.bottom > area.bottom + 1;
        if (outside) problems.add(`cut off: ${line.text}`);
      }
      // A box can also be too small without hiding anything: the letters then leave its paint.
      const holder = line.node.parentElement;
      if (holder && getComputedStyle(holder).display !== "inline") {
        const area = holder.getBoundingClientRect();
        if (area.width > 1 && (line.right > area.right + 1 || line.left < area.left - 1)) {
          problems.add(`wider than its box: ${line.text}`);
        }
      }
    }

    lines.forEach((a, index) => {
      for (const b of lines.slice(index + 1)) {
        if (a.node === b.node) continue;
        const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (across <= 2 || down <= 2) continue;
        const [seenA, seenB] = [inView(a, b), inView(b, a)];
        const together =
          Math.min(seenA.right, seenB.right) - Math.max(seenA.left, seenB.left) > 2 &&
          Math.min(seenA.bottom, seenB.bottom) - Math.max(seenA.top, seenB.top) > 2;
        if (together) problems.add(`overlap: ${a.text} | ${b.text}`);
      }
    });
    return [...problems];
  }, root);
}
