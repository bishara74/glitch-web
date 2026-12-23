"use client";

import { type RefObject, useEffect } from "react";

/**
 * Sets --keyboard on the element to the height the on-screen keyboard covers. Android shrinks the
 * page itself (interactiveWidget in the layout); the iPhone lays its keyboard over the page.
 */
export function useKeyboardRoom(ref: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const element = ref.current;
    const view = window.visualViewport;
    if (!active || !element || !view) return;

    const measure = () => {
      // Pinch-zoom makes the view smaller too, and that is not a keyboard.
      const covered = view.scale > 1.01 ? 0 : window.innerHeight - view.height - view.offsetTop;
      element.style.setProperty("--keyboard", `${Math.max(0, Math.round(covered))}px`);
    };
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
    };
  }, [ref, active]);
}
