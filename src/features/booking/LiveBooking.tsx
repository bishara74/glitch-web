"use client";

import type { ReactNode } from "react";
import type { MapSnapshot } from "@/features/map/snapshot";
import { useStationFeed } from "@/features/map/useStationFeed";
import { useRouter } from "@/i18n/navigation";
import { createBooking } from "./actions";
import { BookView } from "./BookView";

/** The booking screen, kept true by the station feed. */
export function LiveBooking({ initial, heading }: { initial: MapSnapshot; heading: ReactNode }) {
  const router = useRouter();
  return (
    <BookView
      {...useStationFeed(initial)}
      heading={heading}
      book={createBooking}
      onSent={(id) => router.push(`/book/done/${id}`)}
    />
  );
}
