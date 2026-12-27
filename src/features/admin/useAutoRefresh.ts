"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export const refreshEveryMs = 15_000;

/**
 * Next.js answers a refresh that can't reach the server by loading the page from scratch, which
 * would lose what is on screen. So ask for a small file first.
 */
async function reachable(): Promise<boolean> {
  try {
    const answer = await fetch("/favicon.ico", {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    return answer.ok;
  } catch {
    return false;
  }
}

/**
 * Asks for fresh data every 15 seconds, or `everyMs`, while the page is visible, and at once when it
 * comes back. Without `refresh` it asks for nothing.
 * `stale` turns true when an attempt brought nothing: the data is still the one it asked about.
 */
export function useAutoRefresh(
  asOf: string | null,
  refresh: (() => void) | undefined,
  everyMs = refreshEveryMs,
) {
  const [staleAsOf, setStaleAsOf] = useState<string | null>();
  const latest = useRef(asOf);
  const asked = useRef<{ asOf: string | null; at: number }>(null);
  useEffect(() => {
    latest.current = asOf;
  }, [asOf]);

  const attempt = useCallback(async () => {
    if (!refresh || document.visibilityState !== "visible" || !navigator.onLine) return;
    const last = asked.current;
    if (last && last.asOf === latest.current && performance.now() - last.at > 10_000) {
      setStaleAsOf(latest.current);
    }
    if (!(await reachable())) return setStaleAsOf(latest.current);
    // The oldest unanswered attempt counts, so quick ones in a row don't hide a failure.
    if (last?.asOf !== latest.current) {
      asked.current = { asOf: latest.current, at: performance.now() };
    }
    refresh();
  }, [refresh]);

  useEffect(() => {
    const now = () => void attempt();
    const timer = window.setInterval(now, everyMs);
    document.addEventListener("visibilitychange", now);
    window.addEventListener("online", now);
    // Out of the browser's back cache: as old as when it was left.
    const restored = (event: PageTransitionEvent) => void (event.persisted && now());
    window.addEventListener("pageshow", restored);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("online", now);
      window.removeEventListener("pageshow", restored);
    };
  }, [attempt, everyMs]);

  return { stale: staleAsOf === asOf, attempt };
}
