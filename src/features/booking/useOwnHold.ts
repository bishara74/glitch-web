"use client";

import { useEffect, useState } from "react";
import type { MapSnapshot } from "@/features/map/snapshot";
import {
  type Back,
  keepHold,
  mapCatchesUpMs,
  type OwnHold,
  readHold,
  released,
  seenFromHere,
  takeBack,
} from "./ownHold";

/**
 * The booking page's view of the map after the details screen. `isSettling` until the tab's memory
 * has been read: nothing may leave the choice before that.
 */
export function useOwnHold(snapshot: MapSnapshot, release: () => Promise<void>) {
  const [state, setState] = useState<{ hold: OwnHold | null; back: Back | null } | null>(null);

  useEffect(() => {
    let timer = 0;
    const back = takeBack();
    const hold = readHold();
    // A full page load left without the details screen letting go.
    if (hold && hold.releasedAt === null) {
      release()
        .catch(() => {})
        .finally(released);
    }
    const age = hold?.releasedAt ? Date.now() - hold.releasedAt : 0;
    const fresh = hold && age < mapCatchesUpMs ? hold : null;
    queueMicrotask(() => setState({ hold: fresh, back }));
    if (fresh) {
      timer = window.setTimeout(() => {
        keepHold(null);
        setState((now) => now && { ...now, hold: null });
      }, mapCatchesUpMs - age);
    }
    return () => window.clearTimeout(timer);
  }, [release]);

  return {
    snapshot: state ? seenFromHere(snapshot, state.hold, state.back) : snapshot,
    isSettling: state === null,
    reopenSheet: state?.back?.sheet ?? false,
  };
}
