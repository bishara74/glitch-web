"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { stations, type StationId } from "@/features/map/geometry";
import type { ZonePrice } from "@/features/map/snapshot";
import { countOf, leftToRight } from "@/i18n/format";
import { Button } from "@/ui/Button";
import { AsidePrice } from "./AsidePrice";
import { useBookLabel } from "./useBookLabel";

export interface SheetFooterProps {
  picks: readonly StationId[];
  taken: readonly StationId[];
  prices: ZonePrice[];
  /** The booking's length; null when there is no time to price. */
  minutes: number | null;
  bookingEnabled: boolean;
  isOffline: boolean;
  status: "idle" | "submitting";
  /** Times are still coming. */
  isLoading: boolean;
  /** Something the customer should know before pressing Book, such as a refusal. */
  message: string | null;
  /** What can be done about it. */
  offer?: ReactNode;
  /** The request has arrived, and its page waits for a connection. */
  isHeldUp?: boolean;
  /** No start of the day is free: the time controls already say so. */
  isAllTaken: boolean;
  onBook: () => void;
}

/** The price, a line about what just happened, and the Book button. */
export function SheetFooter(props: SheetFooterProps) {
  const { picks, taken, prices, minutes, status, isOffline, isLoading, isAllTaken } = props;
  const t = useTranslations("details");
  const tBook = useTranslations("book");
  const locale = useLocale();
  const label = useBookLabel(picks, "sheet");

  const names = stations
    .filter(({ id }) => taken.includes(id))
    .map(({ label }) => leftToRight(label))
    .join(locale === "ar" ? "، " : ", ");
  const takenLine =
    names && !isAllTaken ? t("justTaken", { stations: names, ...countOf(taken.length) }) : null;
  const { isHeldUp = false } = props;
  const line = isOffline && !isHeldUp ? tBook("offline") : (props.message ?? takenLine);

  const unavailable = isHeldUp
    ? t("waitingForInternet")
    : isOffline
      ? t("needInternet")
      : isLoading
        ? t("loadingTimes")
        : minutes === null || isAllTaken
          ? t("noTimeToBook")
          : taken.length > 0
            ? t("removeTakenFirst")
            : undefined;

  return (
    <>
      {minutes !== null && !isLoading && <AsidePrice prices={prices} minutes={minutes} />}
      {/* Out of the flow while empty, so that it takes no room. It stays, so that it is heard. */}
      <div role="status" className={line ? "grid justify-items-start gap-1" : "sr-only"}>
        {line ? (
          <>
            <p className="type-note-strong">{line}</p>
            {!isOffline && props.offer}
          </>
        ) : (
          // The button says it to the eye; this says it to a screen reader, once.
          status === "submitting" && <p>{t("submitting")}</p>
        )}
      </div>
      {props.bookingEnabled ? (
        <Button
          busy={status === "submitting"}
          unavailable={unavailable}
          onClick={props.onBook}
          className="w-full"
        >
          {status === "submitting" ? t("submitting") : label}
        </Button>
      ) : (
        <p className="type-note-strong">{tBook("off")}</p>
      )}
    </>
  );
}
