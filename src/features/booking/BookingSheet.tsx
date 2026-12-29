"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode, RefObject } from "react";
import type { StationId } from "@/features/map/geometry";
import { formatDate } from "@/i18n/format";
import { Button } from "@/ui/Button";
import { Loading, Skeleton } from "@/ui/Skeleton";
import { AsideControllers } from "./AsideControllers";
import { useHourly } from "./AsidePrice";
import { AsideTime } from "./AsideTime";
import { BookingSheetFrame } from "./BookingSheetFrame";
import { bookingDetails, type DetailsInput } from "./details";
import { zoneName } from "./panel";
import { SheetChips } from "./SheetChips";
import { SheetFooter } from "./SheetFooter";

export interface BookingSheetProps extends DetailsInput {
  open: boolean;
  /** "Change stations", Escape and a press beside the sheet. */
  onClose: () => void;
  /** Closes the sheet and goes to the day choice on the map. */
  onChangeDay: () => void;
  /** The Continue button. */
  returnTo: RefObject<HTMLElement | null>;
  /** Picked stations that somebody else has taken: hatched, and a press removes one. */
  taken: readonly StationId[];
  onRemove: (id: StationId) => void;
  onTime: (at: string, minutes: number) => void;
  controllers: number;
  onControllers: (value: number) => void;
  onBook: () => void;
  /** "submitting" while the booking is being made. */
  status?: "idle" | "submitting";
  /** A line above the Book button: a refused rule, a failed try. Read out when it appears. */
  message?: string | null;
  /** What can be done about that line. */
  offer?: ReactNode;
  /** The start times are still coming. */
  isLoading?: boolean;
  isOffline?: boolean;
  /** The request has arrived, and its page waits for a connection. */
  isHeldUp?: boolean;
  /** Nobody knows whether the last press arrived: pressing again must stay possible. */
  isUnsure?: boolean;
  /** The request has arrived and its page is coming: the sheet stays as it is. */
  isFrozen?: boolean;
}

/** "Booking details" on a phone (docs/design/Main-phone.dc.html). */
export function BookingSheet(props: BookingSheetProps) {
  const { picks, taken, filter, window, snapshot, status = "idle", isLoading = false } = props;
  const t = useTranslations("details");
  const tZones = useTranslations("book.zones");
  const locale = useLocale();
  const hourly = useHourly();
  const { day, device, prices, times } = bookingDetails(props);

  return (
    <BookingSheetFrame
      open={props.open}
      onClose={props.onClose}
      returnTo={props.returnTo}
      title={t("title")}
      closeLabel={t("changeStations")}
      isFrozen={props.isFrozen}
      footer={
        <SheetFooter
          picks={picks}
          taken={taken}
          prices={prices}
          minutes={times?.length ?? null}
          bookingEnabled={snapshot.rules.bookingEnabled}
          isOffline={props.isOffline ?? false}
          status={status}
          isHeldUp={props.isHeldUp}
          isLoading={isLoading}
          message={props.message ?? null}
          offer={props.offer}
          isAllTaken={status === "idle" && !props.isUnsure && (times?.isAllTaken ?? false)}
          onBook={props.onBook}
        />
      }
    >
      <div className="grid gap-2.5">
        <p className="type-note-strong text-ink-muted">
          {tZones(zoneName(picks, filter))}
          {prices.length > 0 && <span className="text-ink"> · {hourly(prices)}</span>}
        </p>
        <SheetChips picks={picks} taken={taken} onRemove={props.onRemove} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 bg-surface-raised px-3.5 py-3">
        <p className="type-text-strong">{formatDate(day, locale)}</p>
        <Button kind="quiet" onClick={props.onChangeDay} className="type-link-sm whitespace-nowrap">
          {t("changeDay")}
        </Button>
      </div>
      {isLoading ? (
        <Loading label={t("loadingTimes")}>
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-12" />
            ))}
          </div>
        </Loading>
      ) : window && times ? (
        <AsideTime times={times} window={window} clock={snapshot.schedule} onTime={props.onTime} />
      ) : (
        <p className="type-note-strong">{t("noTimes")}</p>
      )}
      {!isLoading && window && device === "race" && (
        <p className="type-note-strong">{t("onePlayer")}</p>
      )}
      {!isLoading && window && device === "ps5" && (
        <AsideControllers value={props.controllers} onChange={props.onControllers} />
      )}
      <p className="type-note text-ink-muted">{t("sheetNote")}</p>
    </BookingSheetFrame>
  );
}
