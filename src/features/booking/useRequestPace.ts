"use client";

import { useEffect, useState } from "react";

const whileWaiting = 10_000;
/* Booked can still be cancelled, and a request that ran out can still be confirmed. */
const onceAnswered = 60_000;
const watchExpiredFor = 30 * 60_000;
/* The tick closes a booking shortly after its end, or later when it is behind. */
const watchEndedFor = 10 * 60_000;
/* The longest a timer can wait. */
const longest = 2 ** 31 - 1;

interface Watched {
  state: string;
  /** When the booking ends, and when it was read: both by the server's clock. */
  endsAt?: string;
  asOf?: string;
}

/** How often to ask again how the request stands; null once nothing can change it. */
export function useRequestPace({ state, endsAt, asOf }: Watched): number | null {
  const left =
    state === "expired"
      ? watchExpiredFor
      : state === "confirmed" && endsAt && asOf
        ? Math.max(0, Date.parse(endsAt) + watchEndedFor - Date.parse(asOf))
        : null;
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (left === null) return;
    const timer = window.setTimeout(() => setDone(state), Math.min(left, longest));
    return () => window.clearTimeout(timer);
  }, [state, left]);

  if (state === "waiting" || state === "unavailable") return whileWaiting;
  return left === null || left === 0 || done === state ? null : onceAnswered;
}
