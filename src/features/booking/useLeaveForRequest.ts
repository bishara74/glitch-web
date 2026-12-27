"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** How long the change of page may take before the request's page is loaded from scratch. */
const patience = 10_000;

interface Options<Target> {
  /** Opens the next page; `byLoad` as a full page load. */
  go: (target: Target, byLoad: boolean) => void;
  /** The customer is back on the booking page: nothing of the sent booking is left on it. */
  reset: () => void;
  /** The page was left or hidden on the way: what must not be there afterwards. */
  gone?: () => void;
}

/**
 * From "staff have it", or "we need your details", until the next page shows. The booking page holds still meanwhile:
 * any change of its address would cancel the change of page.
 */
export function useLeaveForRequest<Target>({ go, reset, gone }: Options<Target>) {
  const [sent, setSent] = useState<{ target: Target } | null>(null);
  const wasHidden = useRef(false);

  const comeBack = useEffectEvent(() => {
    if (!sent) return;
    setSent(null);
    reset();
  });
  const pageLeft = useEffectEvent(() => {
    if (sent) gone?.();
  });
  const load = useEffectEvent((target: Target) => go(target, true));

  // Next.js keeps a page that was left, with its effects undone, and the browser can as well.
  useEffect(() => {
    if (wasHidden.current) comeBack();
    const restored = (event: PageTransitionEvent) => void (event.persisted && comeBack());
    // At once, so that a copy the browser keeps of the page has nothing in it.
    const hidden = () => flushSync(pageLeft);
    window.addEventListener("pageshow", restored);
    window.addEventListener("pagehide", hidden);
    return () => {
      wasHidden.current = true;
      pageLeft();
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("pagehide", hidden);
    };
  }, []);

  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => load(sent.target), patience);
    return () => window.clearTimeout(timer);
  }, [sent]);

  return {
    isLeaving: sent !== null,
    leave(target: Target) {
      setSent({ target });
      go(target, false);
    },
  };
}
