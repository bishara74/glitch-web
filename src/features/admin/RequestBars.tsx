"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/ui/Button";
import { OfflineBar } from "@/ui/OfflineBar";
import { LiveDataOld } from "./LiveDataOld";

/**
 * What comes and goes while the page is open. It comes after the list and stays at the foot of the
 * screen, so that its coming or going never moves a button under a thumb.
 */
export function RequestBars({
  offline,
  stale,
  liveOld,
  onRetry,
}: {
  offline: boolean;
  /** The list could not be refreshed. */
  stale: boolean;
  liveOld: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations("requestsPage");
  return (
    <div className="request-bars sticky bottom-0 z-10">
      <OfflineBar offline={offline}>{t("offline")}</OfflineBar>
      <div role="status">
        {!offline && stale && (
          <p className="type-text-strong flex flex-wrap items-center justify-between gap-3 bg-surface-raised p-3 inset-ring-2 inset-ring-danger">
            {t("stale")}
            <Button kind="secondary" onClick={onRetry}>
              {t("retry")}
            </Button>
          </p>
        )}
      </div>
      <LiveDataOld old={liveOld} />
    </div>
  );
}
