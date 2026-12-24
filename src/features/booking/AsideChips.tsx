"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { stations, type StationId } from "@/features/map/geometry";
import { RemovableStationChip } from "@/ui/Chip";

interface AsideChipsProps {
  picks: readonly StationId[];
  onRemove: (id: StationId) => void;
}

/** The picked stations, by number. Pressing one takes it off. */
export function AsideChips({ picks, onRemove }: AsideChipsProps) {
  const t = useTranslations("book");
  const list = useRef<HTMLDivElement>(null);
  /* Where the keyboard goes after the chip it was on is gone. */
  const focusAt = useRef<number | null>(null);
  const chosen = stations
    .filter(({ id }) => picks.includes(id))
    .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));

  useEffect(() => {
    if (focusAt.current === null) return;
    const chips = list.current?.querySelectorAll("button") ?? [];
    (chips[Math.min(focusAt.current, chips.length - 1)] ?? list.current)?.focus();
    focusAt.current = null;
  }, [picks.length]);

  return (
    <div ref={list} tabIndex={-1} className="flex flex-wrap gap-2 empty:hidden">
      {chosen.map(({ id, label }, index) => (
        <RemovableStationChip
          key={id}
          number={label}
          removeLabel={t("removeStation", { number: label })}
          onRemove={() => {
            focusAt.current = index;
            onRemove(id);
          }}
        />
      ))}
      {chosen.length === 0 && (
        <p className="type-empty w-full p-4 text-ink-muted inset-ring inset-ring-metal">
          {t("panelEmpty")}
        </p>
      )}
    </div>
  );
}
