"use client";

import { useEffect, useState } from "react";

/**
 * The time on the server, counting. A counter phone's own clock can be wrong, so this is the
 * server's reading plus the time that has passed here since it arrived.
 */
export function useServerNow(asOf: string): Date {
  const [clock, setClock] = useState({ asOf, elapsedMs: 0 });
  useEffect(() => {
    const start = performance.now();
    const wallStart = Date.now();
    // performance.now can stand still while the phone sleeps; the phone's clock does not. Its
    // reading may be wrong, but the time it counts between two looks is not.
    const tick = () =>
      setClock({ asOf, elapsedMs: Math.max(performance.now() - start, Date.now() - wallStart) });
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [asOf]);
  return new Date(Date.parse(asOf) + (clock.asOf === asOf ? clock.elapsedMs : 0));
}
