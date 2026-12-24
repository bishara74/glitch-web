"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { deviceOf } from "@/features/map/choices";
import { MapFilters } from "@/features/map/MapFilters";
import type { FeedState } from "@/features/map/feedStore";
import { useMapView } from "@/features/map/useMapView";
import { countOf, leftToRight } from "@/i18n/format";
import { OfflineBar } from "@/ui/OfflineBar";
import { BookBar } from "./BookBar";
import { BookMap } from "./BookMap";
import { DayButton } from "./DayButton";
import { useSummary } from "./useSummary";
import { useTakenPicks } from "./useTakenPicks";
import { useWindowStates } from "./useWindowStates";

export interface BookViewProps extends FeedState {
  isOffline: boolean;
  /** The title and the line under it, from the server. */
  heading: ReactNode;
}

/** The booking screen for one moment of the map. It needs a <Suspense> above it. */
export function BookView(props: BookViewProps) {
  const { snapshot, now, isStale, staleMinutes, isOffline, heading } = props;
  const t = useTranslations("book");
  const locale = useLocale();
  const map = useMapView({ maxStations: snapshot.rules.maxStations });
  const { days, day, main, race, states, pickDay } = useWindowStates(snapshot, now);
  const { picks, taken } = useTakenPicks(map.picked, states, map.drop);
  const [first] = picks;
  const device = first === undefined ? map.device : deviceOf(first);
  const shown = device === "race" ? race : main;
  const summary = useSummary({ snapshot, now, filter: map, picks, states, ...shown });

  /* Booking online comes later. The line stays until the selection changes, by hand or not. */
  const selection = `${picks.join()}|${taken?.join() ?? ""}`;
  const [askedFor, setAskedFor] = useState<string | null>(null);
  if (askedFor !== null && askedFor !== selection) setAskedFor(null);
  const soon = askedFor === selection && picks.length > 0 ? t("opensSoon") : null;
  const stale = !isStale
    ? null
    : staleMinutes > 0
      ? t("stale", countOf(staleMinutes))
      : t("staleUnknown");

  return (
    <>
      <div className="-mx-(--margin)">
        <OfflineBar offline={isOffline}>{t("offline")}</OfflineBar>
      </div>
      {heading}
      <div className="pt-3">
        <MapFilters
          device={map.device}
          tier={map.tier}
          onDevice={map.pressDevice}
          onTier={map.pressTier}
        />
      </div>
      <BookMap
        states={states}
        picked={picks}
        filter={map}
        floor={map.floor}
        maxStations={map.maxStations}
        onStation={map.pressStation}
        onZone={map.pressZone}
        onFloor={map.pressFloor}
        dayButton={<DayButton days={days} day={day} onPick={pickDay} />}
      />
      <BookBar
        {...summary}
        stale={stale}
        canContinue={picks.length > 0}
        bookingEnabled={snapshot.rules.bookingEnabled}
        onContinue={() => setAskedFor(selection)}
        notice={
          soon ??
          (taken &&
            t("taken", { stations: taken.map(leftToRight).join(locale === "ar" ? "، " : ", ") }))
        }
      />
    </>
  );
}
