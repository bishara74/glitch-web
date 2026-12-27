"use client";

import { useTranslations } from "next-intl";
import { AlertIcon } from "@/ui/icons";
import { formatLeft, soonSeconds } from "./requestView";

/** How long staff still have. Not a live region: a screen reader reads it when it gets there. */
export function RequestTimeLeft({ seconds }: { seconds: number }) {
  const t = useTranslations("requestsPage");
  const soon = seconds <= soonSeconds;
  return (
    <p
      className={`grid justify-items-end text-end ${soon ? "px-2 py-1 inset-ring-2 inset-ring-danger" : ""}`}
    >
      <bdi dir="ltr" className="type-number-tile tabular-nums">
        {formatLeft(seconds)}
      </bdi>
      <span className="type-helper text-ink-muted">{t("left")}</span>
      {soon && (
        <span className="type-label flex items-center gap-1.5">
          <AlertIcon size={16} />
          {t("soon")}
        </span>
      )}
    </p>
  );
}

/** The share of the request's time that is left, emptying. Striped once it is running out. */
export function RequestMeter({ seconds, total }: { seconds: number; total: number }) {
  const share = total > 0 ? Math.min(100, (seconds / total) * 100) : 0;
  return (
    <span aria-hidden="true" className="request-meter">
      <span data-soon={seconds <= soonSeconds || undefined} style={{ inlineSize: `${share}%` }} />
    </span>
  );
}
