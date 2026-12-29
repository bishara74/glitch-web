"use client";

import { useEffect } from "react";
import { forgottenSince } from "./forgotten";

/**
 * The browser may keep a page that was left and show it again as it was. One from before this
 * browser forgot its bookings is loaded anew.
 */
export function useReloadWhenForgotten(): void {
  useEffect(() => {
    function restored(event: PageTransitionEvent) {
      if (event.persisted && forgottenSince(performance.timeOrigin)) window.location.reload();
    }
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);
}
