"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";
import { Button } from "@/ui/Button";
import { OfflineBar } from "@/ui/OfflineBar";
import { LiveDataOld } from "./LiveDataOld";
import { useBarsClearance } from "./useBarsClearance";

/**
 * What comes and goes while the page is open. It comes after the list and stays at the foot of the
 * screen, so that its coming or going never moves a button under a thumb. It takes a third of the
 * screen at most, and scrolls inside beyond that.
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
  const box = useRef<HTMLDivElement>(null);
  const scrolls = useBarsClearance(box);
  return (
    <div
      ref={box}
      // Something that scrolls has to be reachable with a keyboard.
      {...(scrolls && { tabIndex: 0, role: "group", "aria-label": t("notices") })}
      className="request-bars sticky bottom-0 z-10 max-h-[33dvh] overflow-y-auto"
    >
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
