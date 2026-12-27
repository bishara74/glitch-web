import { useLayoutEffect, useRef } from "react";

/** How long pointer presses are ignored after a button came to mean something else. */
export const settleMs = 700;

/**
 * Says whether a press may be taken: not for a moment after the button appeared, or after
 * `meaning` changed, as a thumb may already be on its way to what was there before.
 */
export function useSettled(meaning: string): () => boolean {
  const changedAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    changedAt.current = performance.now();
  }, [meaning]);
  return () => changedAt.current !== null && performance.now() - changedAt.current >= settleMs;
}
