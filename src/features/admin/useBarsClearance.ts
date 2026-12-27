"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * Keeps the control with the keyboard focus clear of the bars stuck to the foot of the screen: the page scrolls as
 * far as they are really tall. Answers whether their content has to scroll inside them.
 */
export function useBarsClearance(ref: RefObject<HTMLDivElement | null>): boolean {
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const bars = ref.current;
    if (!bars || typeof ResizeObserver === "undefined") return;
    const page = document.documentElement;
    const reveal = () => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || bars.contains(focused)) return;
      if (focused.closest("dialog")) return;
      // Only for keyboard focus. After a tap the page never scrolls by itself: that would put
      // another button under the finger.
      if (!focused.matches(":focus-visible")) return;
      const control = focused.getBoundingClientRect();
      const top = bars.getBoundingClientRect().top;
      // A whole card can be taller than the room above the bars; scrolling to it would not help.
      if (bars.offsetHeight && control.bottom > top && control.height < top) {
        focused.scrollIntoView({ block: "nearest" });
      }
    };
    const measure = () => {
      const height = bars.offsetHeight;
      page.style.scrollPaddingBlockEnd = height ? `${height + 8}px` : "";
      setScrolls(bars.scrollHeight > bars.clientHeight + 1);
      // A bar can appear over the control that already has the focus.
      reveal();
    };
    const observer = new ResizeObserver(measure);
    for (const part of [bars, ...bars.children]) observer.observe(part);
    document.addEventListener("focusin", reveal);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", reveal);
      page.style.scrollPaddingBlockEnd = "";
    };
  }, [ref]);
  return scrolls;
}
