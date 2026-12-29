"use client";

import { useTranslations } from "next-intl";
import type { RefObject } from "react";
import { useSettled } from "@/features/admin/useSettled";
import { countOf } from "@/i18n/format";
import type { CustomerRequest } from "@/server/booking/customer-request";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { useDayTime } from "./useDayTime";

/** The question before a booking is given up. The harmless answer comes first. */
export function CancelDialog({
  request,
  utcOffsetMinutes,
  cutoffMinutes,
  isTooLate,
  offline,
  returnTo,
  onClose,
  onConfirm,
}: {
  request: CustomerRequest;
  utcOffsetMinutes: number | null;
  cutoffMinutes: number;
  isTooLate: boolean;
  offline: boolean;
  returnTo: RefObject<HTMLElement | null>;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("myBookings");
  const dayTime = useDayTime(utcOffsetMinutes);
  const withdraws = request.state === "waiting";
  /* A double tap on the card's button can end here, before the question was read. */
  const settled = useSettled(request.id);
  return (
    <Dialog
      open
      onClose={onClose}
      returnTo={returnTo}
      title={t(withdraws ? "askWithdraw" : "askCancel", dayTime(request.startsAt))}
      actions={
        <>
          <Button kind="secondary" onClick={onClose}>
            {t("keep")}
          </Button>
          <Button
            kind="danger"
            unavailable={
              isTooLate
                ? t("tooLate", countOf(cutoffMinutes))
                : offline
                  ? t("needInternet")
                  : undefined
            }
            // Only a pointer: a keyboard or screen reader press has no count of taps.
            onClick={(event) => (event.detail === 0 || settled()) && onConfirm()}
          >
            {t(withdraws ? "withdraw" : "cancel")}
          </Button>
        </>
      }
    >
      <p>{t("askLead")}</p>
    </Dialog>
  );
}
