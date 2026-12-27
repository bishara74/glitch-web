"use client";

import { useTranslations } from "next-intl";
import { cut } from "@/ui/cut";
import { AlertIcon } from "@/ui/icons";
import type { DecidedRequest } from "./requests";
import { useSettled } from "./useSettled";
import { whatsappLink, type MessageWords } from "./whatsapp";

/** What is left for staff to do about an answered request: tell the customer, make a PC login. */
export function DecidedExtras({
  one,
  words,
  utcOffsetMinutes,
  place = "",
  compact = false,
}: {
  one: DecidedRequest;
  words: MessageWords;
  utcOffsetMinutes: number | null;
  /** Changes when the button may have moved under a thumb. */
  place?: string;
  /** In a list: as wide as its words, at the start of the row. */
  compact?: boolean;
}) {
  const t = useTranslations("requestsPage");
  const settled = useSettled(place);
  const answered = one.outcome === "confirmed" || one.outcome === "refused";
  const login = one.login === "name_taken" || one.login === "failed" ? one.login : null;
  const href = whatsappLink(one, words, utcOffsetMinutes);
  if (!answered) return null;
  return (
    <>
      {login && (
        <p className="type-text-strong flex gap-2 p-3 inset-ring inset-ring-line">
          <AlertIcon className="mt-0.5" size={20} />
          {t(login === "failed" ? "loginFailed" : "loginTaken")}
        </p>
      )}
      {one.whatsappOptIn === false ? (
        <p className="type-note text-ink-muted">{t("noWhatsapp")}</p>
      ) : (
        href && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("whatsappFor", { name: one.customerName })}
            // Enter and a screen reader count no clicks, and are never dropped.
            onClick={(event) => event.detail > 0 && !settled() && event.preventDefault()}
            className={`press grid place-items-center bg-surface-raised text-center inset-ring inset-ring-line hover:bg-line-quiet ${
              compact
                ? "type-note-strong mt-1 min-h-11 justify-self-start px-4 py-2"
                : "type-text-strong min-h-13 px-5 py-3"
            } ${cut("sm")}`}
          >
            {t("whatsapp")}
          </a>
        )
      )}
    </>
  );
}
