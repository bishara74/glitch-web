"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";
import { CutCard } from "@/ui/CutCard";
import { AlertIcon, ClockIcon, DoneIcon } from "@/ui/icons";
import { DecidedExtras } from "./DecidedExtras";
import type { DecidedRequest } from "./requests";
import { useWhen } from "./useWhen";
import type { MessageWords } from "./whatsapp";

function OutcomeIcon({ outcome }: { outcome: DecidedRequest["outcome"] }) {
  if (outcome === "confirmed") return <DoneIcon size={18} />;
  if (outcome === "sending" || outcome === "expired") return <ClockIcon size={18} />;
  return <AlertIcon size={18} />;
}

/** What was decided in the last 24 hours, the latest first. */
export function RecentRequests({
  recent,
  now,
  utcOffsetMinutes,
  words,
}: {
  recent: DecidedRequest[];
  now: Date;
  utcOffsetMinutes: number | null;
  words: MessageWords;
}) {
  const t = useTranslations("requestsPage");
  const when = useWhen(now, utcOffsetMinutes);
  const id = useId();
  const comma = useLocale() === "ar" ? "، " : ", ";
  // A new row at the top pushes every button down.
  const order = recent.map((one) => one.id).join();
  return (
    <CutCard as="section" aria-labelledby={id} className="grid grid-cols-1 gap-2">
      <h2 id={id} className="type-title">
        {t("recent")}
      </h2>
      {recent.length === 0 && <p className="text-ink-muted">{t("recentEmpty")}</p>}
      <ul className="divide-y divide-line-quiet">
        {recent.map((one) => (
          <li key={one.id} className="grid gap-0.5 py-3">
            <p className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="type-text-strong flex items-center gap-2">
                <OutcomeIcon outcome={one.outcome} />
                {t(`outcomes.${one.outcome}`)}
              </span>
              <bdi className="type-number text-ink-muted">{when.moment(one.decidedAt)}</bdi>
            </p>
            <p className="type-note break-words">
              <bdi className="type-note-strong">{one.customerName}</bdi>
              {comma}
              <bdi dir="ltr">{one.stationLabels.join(" ")}</bdi>
              {comma}
              {when.day(one.startsAt)} <bdi>{when.range(one.startsAt, one.endsAt)}</bdi>
              {comma}
              <bdi>{one.code}</bdi>
            </p>
            <p className="type-helper flex flex-wrap gap-x-3 text-ink-muted">
              {one.refusalReason && <span>{t(`reasons.${one.refusalReason}`)}</span>}
              {one.decidedBy && <span>{t("by", { name: one.decidedBy })}</span>}
              {one.outcome === "confirmed" && (
                <span>{t(one.inGgleap ? "inGgleap" : "notInGgleap")}</span>
              )}
            </p>
            <DecidedExtras
              one={one}
              words={words}
              utcOffsetMinutes={utcOffsetMinutes}
              place={order}
              compact
            />
          </li>
        ))}
      </ul>
    </CutCard>
  );
}
