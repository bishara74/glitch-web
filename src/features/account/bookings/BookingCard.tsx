"use client";

import { useTranslations } from "next-intl";
import { type MouseEvent, useId } from "react";
import { chipLook, useRequestWords } from "@/features/booking/RequestSummary";
import { Link } from "@/i18n/navigation";
import { countOf } from "@/i18n/format";
import type { CustomerRequest } from "@/server/booking/customer-request";
import { Button, ButtonLink } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import { BackIcon } from "@/ui/icons";
import type { Problem } from "./types";

export interface BookingCardProps {
  request: CustomerRequest;
  utcOffsetMinutes: number | null;
  cutoffMinutes: number;
  /** In the upcoming half, where it can be cancelled. */
  isUpcoming: boolean;
  /** The last minute to cancel has passed since the reading. */
  isTooLate: boolean;
  offline: boolean;
  pending: boolean;
  problem: Problem | null;
  onCancel: () => void;
}

const tagged = ["waiting", "refused", "expired", "cancelled", "failed", "no_show"] as const;

/** One booking. Its date is the way to its page; the whole card takes the press. */
export function BookingCard(props: BookingCardProps) {
  const { request, offline, pending, problem, isTooLate } = props;
  const t = useTranslations("myBookings");
  const r = useTranslations("requestPage");
  const { when, where } = useRequestWords(props);
  const heading = useId();
  const { state } = request;
  const tag = tagged.find((one) => one === state);
  const isOpen = state === "waiting" || state === "confirmed";
  const withdraws = state === "waiting";
  const isNoShow = state === "no_show";

  /* Offline, leaving would swap the list for the browser's error page. */
  const stay = (event: MouseEvent) => {
    if (offline) event.preventDefault();
  };

  const unavailable = isTooLate
    ? t("tooLate", countOf(props.cutoffMinutes))
    : offline
      ? t("needInternet")
      : undefined;

  return (
    <CutCard as="li" data-state={state} className="relative grid gap-3">
      <div>
        <h2 id={heading} className="type-lead">
          <Link
            href={`/book/done/${request.id}`}
            onClick={stay}
            className="flex min-h-11 items-center justify-between gap-3 after:absolute after:inset-0"
          >
            <span className="min-w-0 text-balance">{when}</span>
            <BackIcon className="flex-none rotate-180" />
          </Link>
        </h2>
        <p className="type-body text-ink-muted">{where}</p>
      </div>
      <ul aria-label={r("stations")} className="flex flex-wrap gap-2">
        {request.stations.map(({ id, label }) => (
          <li
            key={id}
            className={`type-number-chip edge grid min-h-12 min-w-12 place-items-center px-2 ${chipLook(props.isUpcoming ? state : "over")}`}
          >
            <bdi>{label}</bdi>
          </li>
        ))}
      </ul>
      <p className="type-body flex flex-wrap items-center justify-between gap-x-3">
        <span>
          {r("code")}{" "}
          <bdi dir="ltr" className="type-text-strong">
            {request.code}
          </bdi>
        </span>
        {tag && <span className="type-note-strong">{t(`tags.${tag}`)}</span>}
      </p>
      {isNoShow && (
        <div className="relative grid gap-2">
          <p className="type-note text-ink-muted">{t("noShow")}</p>
          <ButtonLink href="/book" kind="secondary" onClick={stay}>
            {r("bookAgain")}
          </ButtonLink>
        </div>
      )}
      {props.isUpcoming && !isNoShow && (
        <div className="relative grid min-h-13 items-center gap-2">
          {!isOpen ? (
            <p className="type-note text-ink-muted">{r("cancelledLead")}</p>
          ) : request.cancel.state === "closed" ? (
            <p className="type-note text-ink-muted">{t("cantCancel")}</p>
          ) : (
            <Button
              kind="secondary"
              busy={pending}
              unavailable={pending ? undefined : unavailable}
              onClick={props.onCancel}
              aria-describedby={heading}
            >
              {pending
                ? t(withdraws ? "withdrawing" : "cancelling")
                : t(withdraws ? "withdraw" : "cancel")}
            </Button>
          )}
          <div role="status">
            {problem && <p className="type-error text-ink">{t(`problems.${problem}`)}</p>}
          </div>
        </div>
      )}
    </CutCard>
  );
}
