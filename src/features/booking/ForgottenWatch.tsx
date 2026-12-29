"use client";

import { useEffect } from "react";
import { emptyIfForgotten, emptyTab, forgottenSince, forgottenStorageName } from "./forgotten";

const reloadPage = () => window.location.reload();

/**
 * On every page. When this browser's bookings are removed in another tab, this one empties what it
 * keeps and loads anew; so does a page that the browser kept from before and shows again.
 */
export function ForgottenWatch({ reload = reloadPage }: { reload?: () => void }) {
  useEffect(() => {
    function anew() {
      emptyIfForgotten();
      // What was typed may be written once more before the page is gone.
      window.addEventListener("pagehide", emptyTab, { once: true });
      reload();
    }
    function told(event: StorageEvent) {
      if (event.key === forgottenStorageName && event.newValue) anew();
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted && forgottenSince(performance.timeOrigin)) anew();
    }
    window.addEventListener("storage", told);
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener("storage", told);
      window.removeEventListener("pageshow", restored);
    };
  }, [reload]);
  return null;
}
