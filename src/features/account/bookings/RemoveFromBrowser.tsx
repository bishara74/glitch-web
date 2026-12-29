"use client";

import { useTranslations } from "next-intl";
import { useSettled } from "@/features/admin/useSettled";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";

interface RemoveProps {
  /** A request still waits: its answer will not show here either. */
  isWaiting: boolean;
  offline: boolean;
  pending: boolean;
  failed: boolean;
  asking: boolean;
  onAsk: (asking: boolean) => void;
  onConfirm: () => void;
}

/** For a shared computer: this browser forgets every booking at once. */
export function RemoveFromBrowser(props: RemoveProps) {
  const { offline, pending, failed, asking, onAsk } = props;
  const t = useTranslations("myBookings");
  return (
    <div className="grid gap-2">
      <Button
        kind="secondary"
        busy={pending}
        unavailable={offline && !pending ? t("removeNeedsInternet") : undefined}
        onClick={() => onAsk(true)}
      >
        {t(pending ? "removing" : "remove")}
      </Button>
      <div role="status">
        {failed && <p className="type-error text-ink">{t("removeFailed")}</p>}
      </div>
      {asking && <RemoveQuestion {...props} />}
    </div>
  );
}

function RemoveQuestion({ isWaiting, offline, onAsk, onConfirm }: RemoveProps) {
  const t = useTranslations("myBookings");
  const settled = useSettled("remove");
  return (
    <Dialog
      open
      onClose={() => onAsk(false)}
      title={t("askRemove")}
      actions={
        <>
          <Button kind="secondary" onClick={() => onAsk(false)}>
            {t("removeKeep")}
          </Button>
          <Button
            kind="danger"
            unavailable={offline ? t("removeNeedsInternet") : undefined}
            // As on the cancel question: a double tap must not answer it unread.
            onClick={(event) => {
              if (event.detail !== 0 && !settled()) return;
              onAsk(false);
              onConfirm();
            }}
          >
            {t("removeConfirm")}
          </Button>
        </>
      }
    >
      <p>{t("removeLead")}</p>
      {isWaiting && <p className="mt-2">{t("removeWaiting")}</p>}
    </Dialog>
  );
}
