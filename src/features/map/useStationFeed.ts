"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useOffline } from "@/ui/useOffline";
import { createStationFeed, type FeedState } from "./feedStore";
import type { MapSnapshot } from "./snapshot";

/**
 * The map as the server read it, kept true: changes arrive over Realtime, and without it
 * /api/map/state is read every 30 seconds. `now` is the database's time and moves on by itself, so
 * pass it to whatever decides "soon" and "playing".
 */
export function useStationFeed(initial: MapSnapshot): FeedState & { isOffline: boolean } {
  const [feed] = useState(() => createStationFeed(initial));
  const state = useSyncExternalStore(feed.subscribe, feed.getState, feed.getState);
  useEffect(() => feed.start(), [feed]);
  useEffect(() => feed.offer(initial), [feed, initial]);
  return { ...state, isOffline: useOffline() };
}
