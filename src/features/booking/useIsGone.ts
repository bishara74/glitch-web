"use client";

import { useEffect, useEffectEvent, useRef } from "react";

/**
 * Whether the page was left, for answers that come afterwards. Next.js keeps a left page with its
 * effects undone and may show it again: `onShown` runs then, and when the page first opens.
 */
export function useIsGone(onShown?: () => void) {
  const isGone = useRef(false);
  const shown = useEffectEvent(() => onShown?.());
  useEffect(() => {
    isGone.current = false;
    shown();
    return () => {
      isGone.current = true;
    };
  }, []);
  return isGone;
}
