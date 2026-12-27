"use client";

import { useTranslations } from "next-intl";
import { type FocusEvent, type ReactNode, useEffect, useRef } from "react";
import { stations, type StationId } from "@/features/map/geometry";
import { RemovableStationChip, TakenStationChip } from "@/ui/Chip";

interface AsideChipsProps {
  picks: readonly StationId[];
  /** Said in place of the chips when there are none, and read out when it changes. */
  empty: ReactNode;
  /** Picked, but somebody else has them: hatched. */
  taken?: readonly StationId[];
  onRemove: (id: StationId) => void;
}

/** The picked stations, by number. Pressing one takes it off. */
export function AsideChips({ picks, empty, taken = [], onRemove }: AsideChipsProps) {
  const t = useTranslations("book");
  const tDetails = useTranslations("details");
  const list = useRef<HTMLDivElement>(null);
  const chosen = stations
    .filter(({ id }) => picks.includes(id))
    .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
  const ids = chosen.map(({ id }) => id).join();
  /* The chip the keyboard is on, and the chips as they were last drawn. */
  const held = useRef<string | null>(null);
  const before = useRef(ids);

  /* A chip goes when it is pressed, and when somebody else takes its station. */
  useEffect(() => {
    const was = before.current.split(",");
    before.current = ids;
    const gone = held.current;
    if (!gone || ids.split(",").includes(gone)) return;
    held.current = null;
    if (document.activeElement !== document.body) return;
    const chips = list.current?.querySelectorAll("button") ?? [];
    (chips[Math.min(was.indexOf(gone), chips.length - 1)] ?? list.current)?.focus();
  }, [ids]);

  /* Still on the page after a blur: the keyboard left by itself. A removed chip is not. */
  function leave({ target }: FocusEvent) {
    queueMicrotask(() => {
      if (target.isConnected) held.current = null;
    });
  }

  return (
    <div ref={list} tabIndex={-1} onBlur={leave} className="flex flex-wrap gap-2 empty:hidden">
      {chosen.map(({ id, label }) => (
        <span key={id} className="contents" onFocus={() => (held.current = id)}>
          {taken.includes(id) ? (
            <TakenStationChip
              number={label}
              removeLabel={tDetails("removeTaken", { number: label })}
              onRemove={() => onRemove(id)}
            />
          ) : (
            <RemovableStationChip
              number={label}
              removeLabel={t("removeStation", { number: label })}
              onRemove={() => onRemove(id)}
            />
          )}
        </span>
      ))}
      {chosen.length === 0 && (
        <div
          aria-live="polite"
          className="type-empty w-full p-4 text-ink-muted inset-ring inset-ring-metal"
        >
          {empty}
        </div>
      )}
    </div>
  );
}
