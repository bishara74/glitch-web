"use client";

import { useEffect, useState } from "react";

/**
 * Opens the request's page only once the selection has left the address: changing the address
 * cancels a navigation that is under way. Until then the selection counts as held, so that our own
 * booking is not taken for somebody else's.
 */
export function useLeaveForRequest(picked: number, onSent: (id: string) => void) {
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => {
    if (sent === null || picked > 0) return;
    onSent(sent);
    // The page stays alive behind the next one, so it must not leave again on coming back.
    queueMicrotask(() => setSent(null));
  }, [sent, picked, onSent]);

  return { isLeaving: sent !== null, leave: setSent };
}
