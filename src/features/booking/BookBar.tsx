"use client";

import { useTranslations } from "next-intl";
import type { ReactNode, Ref } from "react";
import { Button } from "@/ui/Button";
import { Legend } from "./Legend";

export interface BookBarProps {
  title: string;
  line: string;
  /** How old the map is, when it is older than it should be. */
  stale: string | null;
  canContinue: boolean;
  bookingEnabled: boolean;
  onContinue: () => void;
  /** Where focus goes back to when the booking sheet closes. */
  continueRef?: Ref<HTMLButtonElement>;
  /** Something that just happened, read out when it appears. */
  notice: string | null;
  /** What can be done about it. */
  offer?: ReactNode;
}

/** The key, what is picked and what it costs, and the screen's main button. */
export function BookBar(props: BookBarProps) {
  const t = useTranslations("book");
  const tDetails = useTranslations("details");
  const { title, line, stale, canContinue, bookingEnabled, onContinue, notice, continueRef } =
    props;
  return (
    <div
      data-book-bar
      className="@container -mx-(--margin) -mb-[env(safe-area-inset-bottom)] flex min-h-33 flex-col gap-3 bg-surface px-(--margin) pt-3 pb-[max(16px,env(safe-area-inset-bottom))] shadow-[0_-1px_0_var(--color-line-quiet)] lg:hidden"
    >
      {stale && <p className="type-legend text-ink-muted">{stale}</p>}
      <Legend />
      <div>
        <div className="flex items-center gap-3 @max-[21rem]:flex-col @max-[21rem]:items-stretch">
          <div className="min-w-0 grow">
            <p aria-live="polite" className="type-text-strong">
              {title}
            </p>
            {/* In a row it holds one line's room, and a second line runs into the space below:
                the button and the title stay where the design has them. */}
            <p aria-live="polite" className="type-picks text-ink-muted @min-[21rem]:h-5">
              {line}
            </p>
          </div>
          {bookingEnabled ? (
            <Button
              ref={continueRef}
              unavailable={canContinue ? undefined : tDetails("pickFirst")}
              onClick={onContinue}
              className="flex-none"
            >
              {t("continue")}
            </Button>
          ) : (
            <p className="type-note-strong max-w-48 @max-[21rem]:max-w-none">{t("off")}</p>
          )}
        </div>
        {/* No gap of its own while it is empty, or the bar would grow by it. */}
        <div role="status">
          {notice && (
            <div className="grid justify-items-start gap-1 pt-2">
              <p className="type-note-strong">{notice}</p>
              {props.offer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
