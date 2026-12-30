"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { CustomerRequest } from "@/server/booking/customer-request";
import { countOf, dayOf, formatDate, formatMoney, formatTime, leftToRight } from "@/i18n/format";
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
  /** How long before the start it can still be cancelled; null when it no longer can. */
  cancelMinutes?: number | null;
}

const chip = "type-number-tile grid min-h-22 min-w-22 place-items-center px-2";

/** Amber says the seats are yours. Outlined: asked for. Faint: not yours. */
const chipLooks = {
  confirmed: `bg-amber text-on-amber ${cut("md")}`,
  waiting: `text-ink cut-edge ${cut("md")}`,
  other: `text-ink-muted cut-edge cut-edge-faint ${cut("md")}`,
};

export const chipLook = (state: CustomerRequest["state"]) =>
  chipLooks[state === "confirmed" || state === "waiting" ? state : "other"];

type WhenProps = Pick<RequestSummaryProps, "request" | "utcOffsetMinutes">;

/** The day and time of a booking, and its zone with the floor. */
export function useRequestWords({ request, utcOffsetMinutes }: WhenProps) {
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
  return { when, where };
}

/** The two lines under the title. */
export function RequestWhen(props: WhenProps) {
  const { when, where } = useRequestWords(props);
  return (
    <>
      <p className="type-lead">{when}</p>
      <p className="type-body text-ink-muted">{where}</p>
    </>
  );
}

/** A line of the list, after its short dash (docs/design/screens/phone-ar-20-booked.png). */
function Line({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span aria-hidden="true" className="mt-2.5 h-1 w-2.5 flex-none bg-white" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** The stations, and what goes with the state. */
export function RequestSummary(props: RequestSummaryProps) {
  const { request, utcOffsetMinutes, payment, cancelMinutes = null } = props;
  const t = useTranslations("requestPage");
  const locale = useLocale();
  const { state } = request;
  const isOver = request.expiresAt !== null && request.expiresAt <= request.asOf;
  const time = (at: string) => formatTime(new Date(at), { utcOffsetMinutes });

  return (
    <>
      <ul aria-label={t("stations")} className="flex flex-wrap gap-2.5">
        {request.stations.map(({ id, label }) => (
          <li key={id} data-state={state} className={`${chip} ${chipLook(state)}`}>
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
      {state === "confirmed" &&
        (request.login || payment || request.lateMinutes !== null || cancelMinutes !== null) && (
          <ul className="type-body grid gap-3">
            {request.login && (
              <Line>
                {request.login.state === "ready"
                  ? t.rich("loginReady", {
                      name: () => (
                        <bdi dir="ltr" className="font-semibold wrap-anywhere">
                          {request.login?.username}
                        </bdi>
                      ),
                    })
                  : t(request.login.state === "preparing" ? "loginPreparing" : "loginCounter")}
              </Line>
            )}
            {payment && (
              <Line>
                {t(payment.perPerson ? "pay" : "paySeat", {
                  price: formatMoney(payment.ils, locale),
                })}
              </Line>
            )}
            {request.lateMinutes !== null && <Line>{t("late", countOf(request.lateMinutes))}</Line>}
            {cancelMinutes !== null && <Line>{t("cancelUntil", countOf(cancelMinutes))}</Line>}
          </ul>
        )}
    </>
  );
}
