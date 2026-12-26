"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { deviceOf } from "@/features/map/choices";
import { MapFilters } from "@/features/map/MapFilters";
import type { FeedState } from "@/features/map/feedStore";
import type { StationId } from "@/features/map/geometry";
import { useMapView } from "@/features/map/useMapView";
import { countOf, leftToRight } from "@/i18n/format";
import { cut } from "@/ui/cut";
import { OfflineBar } from "@/ui/OfflineBar";
import { BookAside } from "./BookAside";
import { BookBar } from "./BookBar";
import { BookMap } from "./BookMap";
import { BookingSheet } from "./BookingSheet";
import { DayButton } from "./DayButton";
import { Legend } from "./Legend";
import { useBookingSheet } from "./useBookingSheet";
import { useSummary } from "./useSummary";
import { useTakenPicks } from "./useTakenPicks";
import { useWindowStates } from "./useWindowStates";

export interface BookViewProps extends FeedState {
  isOffline: boolean;
  /** The title and the line under it, from the server. */
  heading: ReactNode;
}

/**
 * The booking screen for one moment of the map. It needs a <Suspense> above it. Below `lg` it is
 * the phone's column, and the wrappers round its parts have no boxes of their own.
 */
export function BookView(props: BookViewProps) {
  const { snapshot, now, isStale, staleMinutes, isOffline, heading } = props;
  const t = useTranslations("book");
  const locale = useLocale();
  const map = useMapView({ maxStations: snapshot.rules.maxStations });
  const { days, day, main, race, states, pickDay, pickTime } = useWindowStates(
    snapshot,
    now,
    map.device === "race" ? "race" : "other",
  );
  const sheet = useBookingSheet();
  const { picks, taken } = useTakenPicks(map.picked, states, map.drop, sheet.isOpen);
  const [first] = map.picked;
  const device = first === undefined ? map.device : deviceOf(first);
  const shown = device === "race" ? race : main;
  const summary = useSummary({ snapshot, now, filter: map, picks, states, ...shown });

  /* Booking online comes later. The line stays until the selection changes, by hand or not. */
  const selection = `${picks.join()}|${taken?.join() ?? ""}`;
  const [askedFor, setAskedFor] = useState<string | null>(null);
  if (askedFor !== null && askedFor !== selection) setAskedFor(null);
  const soon = askedFor === selection && map.picked.length > 0 ? t("opensSoon") : null;
  const askToBook = () => setAskedFor(selection);
  const gone =
    taken && t("taken", { stations: taken.map(leftToRight).join(locale === "ar" ? "، " : ", ") });
  /* Saved with the booking once there is one. The design starts at two. */
  const [controllers, setControllers] = useState(2);
  const closeSheet = () => {
    setAskedFor(null);
    sheet.close();
  };
  const remove = (id: StationId) => {
    map.drop([id]);
    if (map.picked.length === 1) closeSheet();
  };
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
      <div className="contents lg:flex lg:flex-wrap lg:items-start lg:gap-8 lg:pb-12">
        <div className="contents lg:flex lg:min-w-0 lg:flex-[999_1_560px] lg:flex-col lg:gap-4">
          <div className="contents lg:flex lg:flex-wrap lg:items-end lg:justify-between lg:gap-5">
            {heading}
            <div className="pt-3 lg:flex lg:flex-wrap lg:gap-2 lg:pt-0">
              <MapFilters
                device={map.device}
                tier={map.tier}
                onDevice={map.pressDevice}
                onTier={map.pressTier}
              />
              <DayButton
                variant="bar"
                days={days}
                day={day}
                onPick={pickDay}
                className="max-lg:hidden"
              />
            </div>
          </div>
          <div
            className={`contents lg:block lg:w-fit lg:max-w-full lg:bg-surface lg:p-4 ${cut("lg")}`}
          >
            <BookMap
              states={states}
              clock={snapshot.schedule}
              picked={picks}
              filter={map}
              floor={map.floor}
              maxStations={map.maxStations}
              onStation={map.pressStation}
              onZone={map.pressZone}
              onFloor={map.pressFloor}
              dayButton={<DayButton days={days} day={day} onPick={pickDay} />}
            />
            <div className="mt-3 max-lg:hidden">
              {stale && <p className="type-legend pb-2 text-ink-muted">{stale}</p>}
              <Legend />
            </div>
          </div>
        </div>
        <BookAside
          snapshot={snapshot}
          now={now}
          filter={map}
          picks={picks}
          day={day}
          window={shown.window}
          states={states}
          notice={soon ?? gone}
          controllers={controllers}
          onControllers={setControllers}
          onRemove={map.pressStation}
          onTime={pickTime}
          onBook={askToBook}
        />
      </div>
      <BookBar
        {...summary}
        stale={stale}
        canContinue={picks.length > 0}
        bookingEnabled={snapshot.rules.bookingEnabled}
        onContinue={sheet.open}
        continueRef={sheet.continueRef}
        notice={gone}
      />
      {sheet.isUsed && (
        <BookingSheet
          open={sheet.isOpen}
          onClose={closeSheet}
          onChangeDay={() => {
            setAskedFor(null);
            sheet.changeDay();
          }}
          returnTo={sheet.continueRef}
          snapshot={snapshot}
          now={now}
          filter={map}
          picks={map.picked}
          day={day}
          window={shown.window}
          taken={map.picked.filter((id) => states[id].kind !== "free")}
          onRemove={remove}
          onTime={pickTime}
          controllers={controllers}
          onControllers={setControllers}
          onBook={askToBook}
          message={soon}
          isOffline={isOffline}
        />
      )}
    </>
  );
}
