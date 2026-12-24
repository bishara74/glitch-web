"use client";

import { useCallback, useState } from "react";
import type { Size } from "@/features/map/camera";

/**
 * The size of an element, followed as it changes. `ref` goes on the element. Until `isMeasured`
 * the size is the one given. `isSettled` is false until the first measure has been drawn, so that a
 * page can hold back the movement to it.
 */
export function useBoxSize(initial: Size) {
  const [size, setSize] = useState(initial);
  const [isSettled, setSettled] = useState(false);
  const [isMeasured, setMeasured] = useState(false);
  const ref = useCallback((box: HTMLElement | null) => {
    if (!box) return;
    const measure = () => {
      const { offsetWidth: w, offsetHeight: h } = box;
      // A test's page has no layout, and measures nothing. A row with no buttons is 0 high.
      if (w <= 0) return;
      setSize((was) => (was.w === w && was.h === h ? was : { w, h }));
      setMeasured(true);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setSettled(true)));
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return { ref, size, isMeasured, isSettled };
}
