"use client";

import { useEffect, useEffectEvent, useRef } from "react";

/** The waits between looks: calm, slower each time, and then no more. */
const pace = [5_000, 10_000, 15_000, 30_000, 60_000];

/**
 * Looks on its own while a request is unanswered: when the page opens, when the connection or the
 * page comes back, and after a press at `pace`. `check` says whether to look again later.
 * `round` goes up with every press that got no answer.
 */
export function useSettling(round: number, check: () => Promise<boolean>) {
  const look = useEffectEvent(check);
  const seen = useRef(0);
  useEffect(() => {
    let timer = 0;
    let step = 0;
    let isLive = true;
    const later = () => {
      window.clearTimeout(timer);
      const wait = pace[step++];
      if (wait !== undefined) timer = window.setTimeout(() => void now(), wait);
    };
    const now = async () => {
      if ((await look()) && isLive) later();
    };
    const again = () => {
      step = 0;
      window.clearTimeout(timer);
      void now();
    };
    const shown = () => void (document.visibilityState === "visible" && again());
    window.addEventListener("online", again);
    window.addEventListener("pageshow", shown);
    document.addEventListener("visibilitychange", shown);
    // At once when the page opens or is shown again; after a press, a little later.
    if (round === seen.current) void now();
    else {
      seen.current = round;
      later();
    }
    return () => {
      isLive = false;
      window.clearTimeout(timer);
      window.removeEventListener("online", again);
      window.removeEventListener("pageshow", shown);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [round]);
}
