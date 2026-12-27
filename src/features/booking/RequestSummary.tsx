"use client";

import { useLocale, useTranslations } from "next-intl";
import type { CustomerRequest } from "@/server/booking/customer-request";
import { dayOf, formatDate, formatMoney, formatTime, leftToRight } from "@/i18n/format";
import { cut } from "@/ui/cut";

export interface Payment {
  ils: number;
  /** A racing seat is paid for as a whole, the others per person. */
  perPerson: boolean;
}

interface RequestSummaryProps {
  request: CustomerRequest;
  /** The center's clock; null when it follows its time zone. */
  utcOffsetMinutes: number | null;
  payment: Payment | null;
}

const chip = "type-number-tile grid min-h-22 min-w-22 place-items-center px-2";

/** Amber says the seats are yours. Outlined: asked for. Faint: not yours. */
const chipLooks = {
  confirmed: `bg-amber text-on-amber ${cut("md")}`,
  waiting: `text-ink cut-edge ${cut("md")}`,
  other: `text-ink-muted cut-edge cut-edge-faint ${cut("md")}`,
};

/** The day and time, then the zone and its floor: the two lines under the title. */
export function RequestWhen({ request, utcOffsetMinutes }: Omit<RequestSummaryProps, "payment">) {
  const t = useTranslations("requestPage");
  const locale = useLocale();
  const clock = { utcOffsetMinutes };
  const time = (at: string) => formatTime(new Date(at), clock);
  const comma = locale === "ar" ? "، " : ", ";
  const { floor } = request;
  const when = [
    formatDate(dayOf(new Date(request.startsAt), clock), locale),
    t("fromTo", { start: time(request.startsAt), end: time(request.endsAt) }),
  ].join(comma);
  const where = [
    request.zone[locale],
    floor === 0 ? t("floorGround") : floor === 1 ? t("floorFirst") : null,
  ]
    .filter(Boolean)
    .join(comma);
  return (
    <>
      <p className="type-lead">{when}</p>
      <p className="type-body text-ink-muted">{where}</p>
    </>
  );
}

/** The stations, and what goes with the state. */
export function RequestSummary({ request, utcOffsetMinutes, payment }: RequestSummaryProps) {
  const t = useTranslations("requestPage");
  const locale = useLocale();
  const { state } = request;
  const isOver = request.expiresAt !== null && request.expiresAt <= request.asOf;
  const time = (at: string) => formatTime(new Date(at), { utcOffsetMinutes });

  return (
    <>
      <ul aria-label={t("stations")} className="flex flex-wrap gap-2.5">
        {request.stations.map(({ id, label }) => (
          <li
            key={id}
            data-state={state}
            className={`${chip} ${chipLooks[state === "confirmed" || state === "waiting" ? state : "other"]}`}
          >
            <bdi>{label}</bdi>
          </li>
        ))}
      </ul>
      {state === "waiting" && (
        <div className="grid gap-3">
          <p className="type-text-strong">
            {isOver
              ? t("checking")
              : request.expiresAt
                ? t("heldUntil", { time: leftToRight(time(request.expiresAt)) })
                : t("held")}
          </p>
          <p className="type-body">{t("waitingLead")}</p>
          <p className="type-body">
            {t("code")}{" "}
            <bdi dir="ltr" className="type-subheading">
              {request.code}
            </bdi>
          </p>
        </div>
      )}
      {state === "confirmed" && request.login && (
        <p className="type-body">
          {request.login.state === "ready"
            ? t.rich("loginReady", {
                name: () => (
                  <bdi dir="ltr" className="type-subheading wrap-anywhere">
                    {request.login?.username}
                  </bdi>
                ),
              })
            : t(request.login.state === "preparing" ? "loginPreparing" : "loginCounter")}
        </p>
      )}
      {state === "confirmed" && payment && (
        <ul className="type-body">
          <li className="flex items-start gap-2.5">
            <span aria-hidden="true" className="mt-2.5 h-1 w-2.5 flex-none bg-white" />
            {t(payment.perPerson ? "pay" : "paySeat", {
              price: formatMoney(payment.ils, locale),
            })}
          </li>
        </ul>
      )}
    </>
  );
}
