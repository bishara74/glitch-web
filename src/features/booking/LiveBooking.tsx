"use client";

import type { ReactNode } from "react";
import type { MapSnapshot } from "@/features/map/snapshot";
import { useStationFeed } from "@/features/map/useStationFeed";
import { BookView } from "./BookView";

/** The booking screen, kept true by the station feed. */
export function LiveBooking({ initial, heading }: { initial: MapSnapshot; heading: ReactNode }) {
  return <BookView {...useStationFeed(initial)} heading={heading} />;
}
