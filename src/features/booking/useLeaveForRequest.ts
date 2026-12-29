"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useIsGone } from "./useIsGone";

/** How long the change of page may take before the request's page is loaded from scratch. */
const patience = 10_000;
/** The waits before trying a page again that could not be reached; the last one repeats. */
const retries = [3_000, 5_000, 10_000, 15_000];

interface Options<Target> {
  /** Opens the next page; `byLoad` as a full page load. */
  go: (target: Target, byLoad: boolean) => void;
  /** Whether the server can be reached now. Without it, what the device says is believed. */
  reach?: () => Promise<boolean>;
  /** The customer is back on the booking page: nothing of the sent booking is left on it. */
  reset: () => void;
  /** The page was left or hidden on the way: what must not be there afterwards. */
  gone?: () => void;
}

/**
 * From "staff have it", or "we need your details", until the next page shows. The page holds still
 * meanwhile: any change of its address would cancel the change of page. Without a connection the
 * next page is not asked for, as the browser would show its own "no internet" page instead.
 */
export function useLeaveForRequest<Target>({ go, reach, reset, gone }: Options<Target>) {
  const [sent, setSent] = useState<{ target: Target; isWaiting: boolean } | null>(null);
  const wasHidden = useRef(false);
  const isGone = useIsGone();

  const comeBack = useEffectEvent(() => {
    if (!sent) return;
    setSent(null);
    reset();
  });
  const pageLeft = useEffectEvent(() => {
    if (sent) gone?.();
  });

  /** Opens the page when it can be reached, and otherwise waits. */
  function attempt(target: Target, byLoad: boolean, isStillWanted: () => boolean = () => true) {
    const open = (canOpen: boolean) => {
      if (isGone.current || !isStillWanted()) return;
      setSent({ target, isWaiting: !canOpen });
      if (canOpen) go(target, byLoad);
    };
    if (!navigator.onLine) open(false);
    else if (reach) void reach().then(open);
    else open(true);
  }
  const retry = useEffectEvent(attempt);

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
    if (!sent || sent.isWaiting) return;
    let isLive = true;
    const timer = window.setTimeout(() => retry(sent.target, true, () => isLive), patience);
    return () => {
      isLive = false;
      window.clearTimeout(timer);
    };
  }, [sent]);

  const waitingFor = sent?.isWaiting ? sent.target : null;
  useEffect(() => {
    if (waitingFor === null) return;
    let isLive = true;
    let timer = 0;
    let step = 0;
    const again = () => {
      if (document.visibilityState === "visible") retry(waitingFor, false, () => isLive);
    };
    const later = () => {
      timer = window.setTimeout(
        () => {
          again();
          later();
        },
        retries[Math.min(step++, retries.length - 1)],
      );
    };
    later();
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      isLive = false;
      window.clearTimeout(timer);
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [waitingFor]);

  return {
    isLeaving: sent !== null,
    /** What waits for a connection; null when nothing does. */
    waitingFor,
    leave(target: Target) {
      setSent({ target, isWaiting: false });
      attempt(target, false);
    },
  };
}
