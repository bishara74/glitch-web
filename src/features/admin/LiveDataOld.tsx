"use client";

import { useTranslations } from "next-intl";
import { AlertIcon } from "@/ui/icons";

/**
 * The bar of plan 6.4: what we know from ggLeap is old, or was never read. Answering stays
 * possible. It is about ggLeap, not about whether this page could refresh.
 */
export function LiveDataOld({ old }: { old: boolean }) {
  const t = useTranslations("requestsPage");
  return (
    <div role="status">
      {old && (
        <p className="flex gap-3 border-s-4 border-danger bg-surface-raised p-3">
          <AlertIcon className="mt-0.5" size={20} />
          <span className="min-w-0">
            <span className="type-text-strong block">{t("liveOld")}</span>
            <span className="type-note block">{t("liveOldDo")}</span>
          </span>
        </p>
      )}
    </div>
  );
}
