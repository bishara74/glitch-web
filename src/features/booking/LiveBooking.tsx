"use client";

import { useLocale } from "next-intl";
import type { ReactNode } from "react";
import type { MapSnapshot } from "@/features/map/snapshot";
import { useStationFeed } from "@/features/map/useStationFeed";
import { getPathname, useRouter } from "@/i18n/navigation";
import { closeDetails, createBooking } from "./actions";
import { BookView } from "./BookView";
import { findByFetch, reachSite } from "./connection";
import { useOwnHold } from "./useOwnHold";

/** The booking screen, kept true by the station feed. */
export function LiveBooking({ initial, heading }: { initial: MapSnapshot; heading: ReactNode }) {
  const router = useRouter();
  const locale = useLocale();
  const feed = useStationFeed(initial);
  const own = useOwnHold(feed.snapshot, closeDetails);
  return (
    <BookView
      {...feed}
      {...own}
      heading={heading}
      book={createBooking}
      find={findByFetch}
      reach={reachSite}
      onNeedsDetails={(query, byLoad) => {
        const href = `/book/signup?${query}`;
        if (byLoad) window.location.assign(getPathname({ href, locale }));
        else router.push(href);
      }}
      onSent={(id, isEarlier, byLoad) => {
        const href = `/book/done/${id}${isEarlier ? "?earlier=1" : ""}`;
        if (byLoad) window.location.assign(getPathname({ href, locale }));
        else router.push(href);
      }}
    />
  );
}
