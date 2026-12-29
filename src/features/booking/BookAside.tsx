"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useRef } from "react";
import type { StationId } from "@/features/map/geometry";
import type { MapFilter } from "@/features/map/looks";
import type { MapSnapshot } from "@/features/map/snapshot";
import type { StationStates } from "@/features/map/stationState";
import { formatDate } from "@/i18n/format";
import type { Day } from "@/lib/time";
import { Button } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import { AsideChips } from "./AsideChips";
import { AsideControllers } from "./AsideControllers";
import { AsidePrice, useHourly } from "./AsidePrice";
import { AsideTime } from "./AsideTime";
import { isNothingFree } from "./availability";
import { bookingDetails } from "./details";
import { zoneName } from "./panel";
import type { BookingWindow } from "./slots";
import { useBookLabel } from "./useBookLabel";

interface BookAsideProps {
  snapshot: MapSnapshot;
  now: Date;
  filter: MapFilter;
  picks: readonly StationId[];
  /** The day of the day button. */
  day: Day;
  /** The window the map shows; null when the day has none left. */
  window: BookingWindow | null;
  /** How every station looks in that window. */
  states: StationStates;
  /** Something that just happened, read out when it appears. */
  notice: string | null;
  /** What can be done about it. */
  offer?: ReactNode;
  /** Controllers for each PS5, shared with the phone's booking sheet. */
  controllers: number;
  onControllers: (value: number) => void;
  onRemove: (id: StationId) => void;
  onTime: (at: string, minutes: number) => void;
  onBook: () => void;
  /** Picked stations that somebody else has taken. */
  taken?: readonly StationId[];
  /** The request is on its way to staff. */
  isSending?: boolean;
  isOffline?: boolean;
  /** The request has arrived, and its page waits for a connection. */
  isHeldUp?: boolean;
}

/** "Your booking", beside the map of a wide screen (docs/design/Desktop.dc.html). */
export function BookAside(props: BookAsideProps) {
  const { snapshot, now, filter, picks, window, notice, taken = [], isSending = false } = props;
  const blocked = props.isHeldUp
    ? "waitingForInternet"
    : picks.length === 0
      ? "pickFirst"
      : props.isOffline
        ? "needInternet"
        : taken.length > 0
          ? "removeTakenFirst"
          : null;
  const t = useTranslations("book");
  const tDetails = useTranslations("details");
  const locale = useLocale();
  const label = useBookLabel(picks);
  const hourly = useHourly();
  const { day, device, prices, times } = bookingDetails({ ...props, snapshot, now });
  const starts = useRef<HTMLFieldSetElement>(null);
  const toStarts = () =>
    starts.current?.querySelector<HTMLElement>("button:not([aria-disabled])")?.focus();
  /* "Nothing free" sends the keyboard to another time, so only while there is one to go to. */
  const isFull = picks.length === 0 && isNothingFree(props.states, filter);
  const empty = !times ? (
    t("noTimes")
  ) : !isFull ? (
    t("panelEmpty")
  ) : times.starts.every(({ isOff }) => isOff) ? (
    t("nothingFree")
  ) : (
    <Button kind="quiet" onClick={toStarts}>
      {t("nothingFreeTime")}
    </Button>
  );

  return (
    <CutCard
      as="aside"
      aria-labelledby="booking-title"
      className="flex max-w-105 flex-[1_1_340px] flex-col gap-4.5 max-lg:hidden lg:min-w-auto"
    >
      <div>
        <h2 id="booking-title" className="type-panel-title">
          {t("panelTitle")}
        </h2>
        <p className="type-detail mt-1 text-ink-muted">
          {t(`zones.${zoneName(picks, filter)}`)}
          {prices.length > 0 && <span className="text-ink"> · {hourly(prices)}</span>}
        </p>
        <p className="type-date-line mt-0.5">{formatDate(day, locale)}</p>
      </div>
      {/* A day with no start left says so here, and offers nothing that would do nothing. */}
      <AsideChips picks={picks} taken={taken} empty={empty} onRemove={props.onRemove} />
      {window && times && (
        <AsideTime
          times={times}
          window={window}
          clock={snapshot.schedule}
          startsRef={starts}
          onTime={props.onTime}
        />
      )}
      {window && device === "race" && <p className="type-empty">{tDetails("onePlayer")}</p>}
      {window && device === "ps5" && (
        <AsideControllers value={props.controllers} onChange={props.onControllers} />
      )}
      {picks.length > 0 && window && <AsidePrice prices={prices} minutes={times?.length ?? 0} />}
      <p className="type-note-strong text-ink-muted">{tDetails("note")}</p>
      <div>
        {!snapshot.rules.bookingEnabled && <p className="type-note-strong">{t("off")}</p>}
        {snapshot.rules.bookingEnabled && window && (
          <Button
            busy={isSending}
            unavailable={blocked ? tDetails(blocked) : undefined}
            onClick={props.onBook}
            className="w-full"
          >
            {isSending ? tDetails("submitting") : label}
          </Button>
        )}
        <div role="status">
          {notice ? (
            <div className="grid justify-items-start gap-1 pt-2">
              <p className="type-note-strong">{notice}</p>
              {props.offer}
            </div>
          ) : (
            isSending && <p className="sr-only">{tDetails("submitting")}</p>
          )}
        </div>
      </div>
    </CutCard>
  );
}
