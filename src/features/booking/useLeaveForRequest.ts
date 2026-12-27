"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

/** How long the change of page may take before the request's page is loaded from scratch. */
const patience = 10_000;

interface Options {
  /** Opens the request's page; `byLoad` as a full page load. */
  go: (id: string, isEarlier: boolean, byLoad: boolean) => void;
  /** The customer is back on the booking page: nothing of the sent booking is left on it. */
  reset: () => void;
}

/**
 * From "staff have it" until the request's page shows. The booking page holds still meanwhile:
 * any change of its address would cancel the change of page.
 */
export function useLeaveForRequest({ go, reset }: Options) {
  const [sent, setSent] = useState<{ id: string; isEarlier: boolean } | null>(null);
  const wasHidden = useRef(false);

  const comeBack = useEffectEvent(() => {
    if (!sent) return;
    setSent(null);
    reset();
  });
  const load = useEffectEvent((id: string, isEarlier: boolean) => go(id, isEarlier, true));

  // Next.js keeps a page that was left, with its effects undone, and the browser can as well.
  useEffect(() => {
    if (wasHidden.current) comeBack();
    const restored = (event: PageTransitionEvent) => void (event.persisted && comeBack());
    window.addEventListener("pageshow", restored);
    return () => {
      wasHidden.current = true;
      window.removeEventListener("pageshow", restored);
    };
  }, []);

  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => load(sent.id, sent.isEarlier), patience);
    return () => window.clearTimeout(timer);
  }, [sent]);

  return {
    isLeaving: sent !== null,
    leave(id: string, isEarlier: boolean) {
      setSent({ id, isEarlier });
      go(id, isEarlier, false);
    },
  };
}
