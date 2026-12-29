"use client";

import { useTranslations } from "next-intl";
import type { RefObject } from "react";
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
            onClick={onConfirm}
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
