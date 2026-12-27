"use client";

import { useEffect, useState } from "react";

const whileWaiting = 10_000;
const afterExpiry = 60_000;
/** A request that ran out can still be confirmed, when staff had entered it in ggLeap. */
const watchExpiredFor = 30 * 60_000;

/** How often to ask again how the request stands; null once it is settled. */
export function useRequestPace(state: string): number | null {
  const [isDone, setDone] = useState(false);
  useEffect(() => {
    if (state !== "expired") return;
    const timer = window.setTimeout(() => setDone(true), watchExpiredFor);
    return () => window.clearTimeout(timer);
  }, [state]);

  if (state === "waiting" || state === "unavailable") return whileWaiting;
  return state === "expired" && !isDone ? afterExpiry : null;
}
