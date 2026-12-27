"use client";

import { useLocale } from "next-intl";
import type { ReactNode } from "react";
import type { MapSnapshot } from "@/features/map/snapshot";
import { useStationFeed } from "@/features/map/useStationFeed";
import { getPathname, useRouter } from "@/i18n/navigation";
import { createBooking, findRequest } from "./actions";
import { BookView } from "./BookView";

/** The booking screen, kept true by the station feed. */
export function LiveBooking({ initial, heading }: { initial: MapSnapshot; heading: ReactNode }) {
  const router = useRouter();
  const locale = useLocale();
  return (
    <BookView
      {...useStationFeed(initial)}
      heading={heading}
      book={createBooking}
      find={findRequest}
      onSent={(id, isEarlier, byLoad) => {
        const href = `/book/done/${id}${isEarlier ? "?earlier=1" : ""}`;
        if (byLoad) window.location.assign(getPathname({ href, locale }));
        else router.push(href);
      }}
    />
  );
}
