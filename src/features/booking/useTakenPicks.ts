"use client";

import { useEffect, useState } from "react";
import { stations, type StationId } from "@/features/map/geometry";
import type { StationStates } from "@/features/map/stationState";

/**
 * A picked station that stops being free leaves the selection, so that it can't count towards the
 * limit unseen. Says which ones went, until the selection changes again. While the booking sheet
 * holds the selection (`held`), nothing leaves: the sheet shows the taken ones itself.
 */
export function useTakenPicks(
  picked: readonly StationId[],
  states: StationStates,
  drop: (ids: readonly StationId[]) => void,
  held = false,
  /** Asked before anything leaves: a request of ours may be what took them. */
  isOurs?: () => boolean,
) {
  const picks = picked.filter((id) => states[id].kind === "free");
  const lost = held ? "" : picked.filter((id) => states[id].kind !== "free").join();
  const kept = picks.join();
  const [gone, setGone] = useState<{ labels: string[]; kept: string } | null>(null);

  // Once the selection has moved on, the line is done: picking the same again does not bring it back.
  if (gone && gone.kept !== kept) setGone(null);

  useEffect(() => {
    if (!lost || isOurs?.()) return;
    const ids = lost.split(",") as StationId[];
    drop(ids);
    const labels = stations.filter(({ id }) => ids.includes(id)).map(({ label }) => label);
    // After this render, so that the empty live region is there to announce it.
    queueMicrotask(() => setGone({ labels, kept }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read when something is lost, not a cause
  }, [lost, kept, drop]);

  return { picks, taken: gone && gone.kept === kept ? gone.labels : null };
}
