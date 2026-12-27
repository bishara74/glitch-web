"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { deviceOf } from "@/features/map/choices";
import { MapFilters } from "@/features/map/MapFilters";
import type { FeedState } from "@/features/map/feedStore";
import type { StationId } from "@/features/map/geometry";
import { useMapView } from "@/features/map/useMapView";
import { countOf, leftToRight } from "@/i18n/format";
import { clockTime } from "@/lib/time";
import { cut } from "@/ui/cut";
import { OfflineBar } from "@/ui/OfflineBar";
import { BookAside } from "./BookAside";
import { BookBar } from "./BookBar";
import { BookMap } from "./BookMap";
import { BookingSheet } from "./BookingSheet";
import { DayButton } from "./DayButton";
import { Legend } from "./Legend";
import { useLeaveForRequest } from "./useLeaveForRequest";
import { type Book, type Find, useBookingRequest } from "./useBookingRequest";
import { useBookingSheet } from "./useBookingSheet";
import { useRefusalLine } from "./useRefusalLine";
import { useSummary } from "./useSummary";
import { useTakenPicks } from "./useTakenPicks";
import { useWindowStates } from "./useWindowStates";

export interface BookViewProps extends FeedState {
  isOffline: boolean;
  /** The title and the line under it, from the server. */
  heading: ReactNode;
  /** `createBooking`, or a stand-in where there is no database. */
  book: Book;
  /** Looks up a request that got no answer. */
  find: Find;
  /** Staff have the request: go to the page that says how it stands. */
  onSent: (id: string, isEarlier: boolean, byLoad: boolean) => void;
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
  /* Saved with a console booking. The design starts at two. */
  const [controllers, setControllers] = useState(2);
  const [first] = map.picked;
  const device = first === undefined ? map.device : deviceOf(first);
  const shown = device === "race" ? race : main;
  const leaving = useLeaveForRequest({ go: props.onSent, reset: sheet.close });
  const request = useBookingRequest({
    choice:
      shown.window && map.picked.length > 0
        ? {
            stationIds: [...map.picked],
            startsAt: shown.window.start.toISOString(),
            endsAt: shown.window.end.toISOString(),
            controllers: device === "ps5" ? controllers : null,
          }
        : null,
    book: props.book,
    find: props.find,
    onSent: (id, isEarlier) => {
      // Booked over now: coming back to them, the map would say somebody else took them.
      map.forget();
      leaving.leave(id, isEarlier);
    },
  });
  const { picks, taken } = useTakenPicks(
    map.picked,
    states,
    map.drop,
    sheet.isOpen || request.isHeld || leaving.isLeaving,
  );
  const summary = useSummary({ snapshot, now, filter: map, picks, states, ...shown });

  /* Picked stations to show as taken. A request on its way may itself be what holds them. */
  const lost =
    shown.window && !request.isSending && !request.isUnsure && !leaving.isLeaving
      ? map.picked.filter(
          (id) => states[id].kind !== "free" || request.refusedStations.includes(id),
        )
      : [];
  /* On its way, or arrived and the request's page not yet shown. */
  const isSending = request.isSending || leaving.isLeaving;
  const isHeld = request.isHeld || leaving.isLeaving;
  const line = useRefusalLine(request.refused);
  const gone =
    taken && t("taken", { stations: taken.map(leftToRight).join(locale === "ar" ? "، " : ", ") });
  const send = () => {
    // Written to the address, so that the clock moving on does not change what was asked for.
    if (shown.window) {
      const { start, end } = shown.window;
      const minutes = (end.getTime() - start.getTime()) / 60_000;
      pickTime(clockTime(start, snapshot.schedule), minutes);
    }
    void request.send();
  };
  const closeSheet = () => {
    if (leaving.isLeaving) return;
    request.forget();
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
      <div
        inert={leaving.isLeaving}
        className="contents lg:flex lg:flex-wrap lg:items-start lg:gap-8 lg:pb-12"
      >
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
          picks={isHeld ? map.picked : picks}
          day={day}
          window={shown.window}
          states={states}
          notice={line ?? gone}
          taken={isHeld ? lost : []}
          isSending={isSending}
          isOffline={isOffline}
          controllers={controllers}
          onControllers={setControllers}
          onRemove={map.pressStation}
          onTime={pickTime}
          onBook={send}
        />
      </div>
      <div inert={leaving.isLeaving} className="contents">
        <BookBar
          {...summary}
          stale={stale}
          canContinue={picks.length > 0}
          bookingEnabled={snapshot.rules.bookingEnabled}
          onContinue={sheet.open}
          continueRef={sheet.continueRef}
          notice={gone}
        />
      </div>
      {sheet.isUsed && (
        <BookingSheet
          open={sheet.isOpen}
          onClose={closeSheet}
          onChangeDay={() => {
            request.forget();
            sheet.changeDay();
          }}
          returnTo={sheet.continueRef}
          snapshot={snapshot}
          now={now}
          filter={map}
          picks={map.picked}
          day={day}
          window={shown.window}
          taken={lost}
          onRemove={remove}
          onTime={pickTime}
          controllers={controllers}
          onControllers={setControllers}
          onBook={send}
          status={isSending ? "submitting" : "idle"}
          isFrozen={leaving.isLeaving}
          isUnsure={request.isUnsure}
          message={line}
          isOffline={isOffline}
        />
      )}
    </>
  );
}
