"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/ui/Button";

export interface BookBarProps {
  title: string;
  line: string;
  /** How old the map is, when it is older than it should be. */
  stale: string | null;
  canContinue: boolean;
  bookingEnabled: boolean;
  onContinue: () => void;
  /** Something that just happened, read out when it appears. */
  notice: string | null;
}

/** The key, what is picked and what it costs, and the screen's main button. */
export function BookBar(props: BookBarProps) {
  const t = useTranslations("book");
  const tDetails = useTranslations("details");
  const { title, line, stale, canContinue, bookingEnabled, onContinue, notice } = props;
  return (
    <div
      data-book-bar
      className="@container -mx-(--margin) -mb-[env(safe-area-inset-bottom)] flex min-h-33 flex-col gap-3 bg-surface px-(--margin) pt-3 pb-[max(16px,env(safe-area-inset-bottom))] shadow-[0_-1px_0_var(--color-line-quiet)]"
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
            <p className="type-picks text-ink-muted @min-[21rem]:h-5">{line}</p>
          </div>
          {bookingEnabled ? (
            <Button
              unavailable={canContinue ? undefined : tDetails("pickFirst")}
              onClick={onContinue}
              className="flex-none lg:type-action lg:min-h-13"
            >
              {t("continue")}
            </Button>
          ) : (
            <p className="type-note-strong max-w-48 @max-[21rem]:max-w-none">{t("off")}</p>
          )}
        </div>
        {/* No gap of its own while it is empty, or the bar would grow by it. */}
        <div role="status">{notice && <p className="type-note-strong pt-2">{notice}</p>}</div>
      </div>
    </div>
  );
}

const keys = [
  { name: "free", swatch: "inset-ring-[1.5px] inset-ring-line" },
  {
    name: "booked",
    swatch:
      "bg-[repeating-linear-gradient(135deg,var(--color-hatch)_0_2px,transparent_2px_5px)] inset-ring inset-ring-hatch",
  },
  { name: "playing", swatch: "bg-hatch" },
  { name: "picked", swatch: "bg-amber" },
] as const;

/** What the colours of the seats mean. */
function Legend() {
  const t = useTranslations("map");
  return (
    <ul
      aria-label={t("key")}
      className="type-legend flex flex-wrap gap-x-3.5 gap-y-1 text-ink-muted"
    >
      {keys.map(({ name, swatch }) => (
        <li key={name} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`edge size-3.5 flex-none ${swatch}`} />
          {t(name)}
        </li>
      ))}
    </ul>
  );
}
