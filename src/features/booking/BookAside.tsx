"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { deviceOf } from "@/features/map/choices";
import type { StationId } from "@/features/map/geometry";
import type { MapFilter } from "@/features/map/looks";
import type { MapSnapshot } from "@/features/map/snapshot";
import type { StationStates } from "@/features/map/stationState";
import { formatDate } from "@/i18n/format";
import { businessDay, type Day } from "@/lib/time";
import { Button } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import { AsideChips } from "./AsideChips";
import { AsideControllers } from "./AsideControllers";
import { AsidePrice, useHourly } from "./AsidePrice";
import { AsideTime } from "./AsideTime";
import { isNothingFree } from "./availability";
import { pricesFor, zoneName } from "./panel";
import type { BookingWindow } from "./slots";
import { judged, timeChoices } from "./times";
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
  onRemove: (id: StationId) => void;
  onTime: (at: string, minutes: number) => void;
  onBook: () => void;
}

/** "Your booking", beside the map of a wide screen (docs/design/Desktop.dc.html). */
export function BookAside(props: BookAsideProps) {
  const { snapshot, now, filter, picks, window, notice } = props;
  const t = useTranslations("book");
  const tDetails = useTranslations("details");
  const locale = useLocale();
  const label = useBookLabel(picks);
  const hourly = useHourly();
  /* Saved with the booking once there is one. The design starts at two. */
  const [controllers, setControllers] = useState(2);

  const day = window ? businessDay(window.start, snapshot.schedule) : props.day;
  const stations = judged(picks, filter);
  const prices = pricesFor(snapshot.prices, picks, filter);
  const device = (picks[0] ? deviceOf(picks[0]) : filter.device) ?? "pc";
  const times = window && timeChoices({ snapshot, now, day, device, stations }, window);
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
      <AsideChips picks={picks} empty={empty} onRemove={props.onRemove} />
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
        <AsideControllers value={controllers} onChange={setControllers} />
      )}
      {picks.length > 0 && window && <AsidePrice prices={prices} minutes={times?.length ?? 0} />}
      <p className="type-note-strong text-ink-muted">{tDetails("note")}</p>
      <div>
        {!snapshot.rules.bookingEnabled && <p className="type-note-strong">{t("off")}</p>}
        {snapshot.rules.bookingEnabled && window && (
          <Button
            unavailable={picks.length > 0 ? undefined : tDetails("pickFirst")}
            onClick={props.onBook}
            className="w-full"
          >
            {label}
          </Button>
        )}
        <div role="status">{notice && <p className="type-note-strong pt-2">{notice}</p>}</div>
      </div>
    </CutCard>
  );
}
