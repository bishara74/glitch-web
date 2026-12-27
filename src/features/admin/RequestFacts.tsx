"use client";

import { useLocale, useTranslations } from "next-intl";
import { useDuration } from "@/features/booking/useDuration";
import { countOf, leftToRight } from "@/i18n/format";
import { cut } from "@/ui/cut";
import { AlertIcon, PhoneIcon } from "@/ui/icons";
import type { BookingRequest } from "./requests";
import { useWhen } from "./useWhen";

/** The number to call, and what is being asked for. */
export function RequestFacts({
  request,
  now,
  utcOffsetMinutes,
}: {
  request: BookingRequest;
  now: Date;
  utcOffsetMinutes: number | null;
}) {
  const t = useTranslations("requestsPage");
  const locale = useLocale();
  const duration = useDuration();
  const when = useWhen(now, utcOffsetMinutes);
  const minutes = (Date.parse(request.endsAt) - Date.parse(request.startsAt)) / 60_000;
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={`tel:${request.customerPhone}`}
          aria-label={t("call", { name: request.customerName, phone: request.customerPhone })}
          className={`press type-text-strong flex min-h-11 max-w-full flex-wrap items-center gap-x-2 bg-surface-raised px-2 inset-ring inset-ring-line ${cut("sm")}`}
        >
          <PhoneIcon size={18} />
          <bdi dir="ltr" className="min-w-0 break-all">
            {request.customerPhone}
          </bdi>
        </a>
        {!request.phoneVerified && (
          <span className="type-label flex items-center gap-1.5">
            <AlertIcon size={18} />
            {t("unverified")}
          </span>
        )}
      </div>
      {request.pausedUntil && Date.parse(request.pausedUntil) > now.getTime() && (
        <p className="type-text-strong flex gap-2 p-3 inset-ring inset-ring-line">
          <AlertIcon className="mt-0.5" size={20} />
          {t("pausedUntil", { when: leftToRight(when.moment(request.pausedUntil)) })}
        </p>
      )}
      <p className="type-subheading">
        {when.day(request.startsAt)} <bdi>{when.range(request.startsAt, request.endsAt)}</bdi>
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {request.stations.map((station) => (
          <li
            key={station.id}
            className={`type-number-chip grid min-h-11 min-w-11 place-items-center px-2 inset-ring inset-ring-ink ${cut("sm")}`}
          >
            <bdi>{station.label}</bdi>
          </li>
        ))}
      </ul>
      <p className="type-note text-ink-muted">
        {[
          request.zone[locale],
          duration(minutes),
          request.controllers !== null && t("controllers", countOf(request.controllers)),
        ]
          .filter(Boolean)
          .join(locale === "ar" ? "، " : ", ")}
      </p>
    </div>
  );
}
