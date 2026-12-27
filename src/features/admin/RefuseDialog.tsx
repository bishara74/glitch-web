"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import { useModal } from "@/ui/useModal";
import { requestRefusals, type RequestRefusal } from "./decision-result";
import type { BookingRequest } from "./requests";
import { useWhen } from "./useWhen";

/** Not the shared Dialog: the reasons are choices, not part of what is read out as its description. */
const directionMarks = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

export function RefuseDialog({
  request,
  now,
  utcOffsetMinutes,
  offline,
  onClose,
  onRefuse,
}: {
  request: BookingRequest;
  now: Date;
  utcOffsetMinutes: number | null;
  offline: boolean;
  onClose: () => void;
  onRefuse: (reason: RequestRefusal) => void;
}) {
  const t = useTranslations("requestsPage");
  const when = useWhen(now, utcOffsetMinutes);
  const id = useId();
  const modal = useModal(true, onClose);
  const [reason, setReason] = useState<RequestRefusal | null>(
    request.clash ? "seats_not_available" : null,
  );
  return (
    <dialog
      {...modal}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      className="dialog"
    >
      <CutCard className="grid gap-4 text-ink">
        <div>
          <h2 id={`${id}-title`} className="type-sheet-title text-balance break-words">
            {t.rich("refuseTitle", {
              // The name must not reorder the sentence around it.
              name: () => <bdi>{request.customerName.replace(directionMarks, "")}</bdi>,
            })}
          </h2>
          <div id={`${id}-body`} className="type-body mt-1 text-ink-muted">
            <p>
              {t("code")} <bdi className="type-text-strong text-ink">{request.code}</bdi>
            </p>
            <p>
              {when.day(request.startsAt)} <bdi>{when.range(request.startsAt, request.endsAt)}</bdi>
            </p>
            <p>
              <bdi dir="ltr">{request.stations.map((station) => station.label).join(" ")}</bdi>
            </p>
            <p className="type-text-strong mt-2 text-ink">{t("customerSees")}</p>
          </div>
        </div>
        <fieldset className="grid gap-2">
          <legend className="type-label mb-2">{t("why")}</legend>
          {requestRefusals.map((one) => (
            <label
              key={one}
              className="selectable type-option flex min-h-12 cursor-pointer items-center gap-3 px-3 inset-ring inset-ring-line has-checked:bg-surface-raised has-checked:inset-ring-2 has-checked:inset-ring-ink"
            >
              <input
                type="radio"
                name={`${id}-reason`}
                checked={reason === one}
                onChange={() => setReason(one)}
                className="size-5 flex-none accent-ink"
              />
              {t(`reasons.${one}`)}
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap gap-2 *:flex-auto">
          <Button kind="secondary" onClick={onClose}>
            {t("back")}
          </Button>
          <Button
            kind="danger"
            unavailable={offline ? t("offlineShort") : reason ? undefined : t("chooseReason")}
            onClick={() => reason && onRefuse(reason)}
          >
            {t("refuseSubmit")}
          </Button>
        </div>
      </CutCard>
    </dialog>
  );
}
