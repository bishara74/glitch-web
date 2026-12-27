"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";
import { stations, type StationId } from "@/features/map/geometry";
import { StationChip, TakenStationChip } from "@/ui/Chip";

interface SheetChipsProps {
  picks: readonly StationId[];
  /** Picked, but somebody else has them now. A press takes one off. */
  taken: readonly StationId[];
  onRemove: (id: StationId) => void;
}

/** The picked stations, by number. */
export function SheetChips({ picks, taken, onRemove }: SheetChipsProps) {
  const t = useTranslations("details");
  const list = useRef<HTMLUListElement>(null);
  const chosen = stations
    .filter(({ id }) => picks.includes(id))
    .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
  return (
    <ul
      ref={list}
      tabIndex={-1}
      aria-label={t("yourStations")}
      className="flex flex-wrap gap-2 empty:hidden"
    >
      {chosen.map(({ id, label }) => (
        <li key={id}>
          {taken.includes(id) ? (
            <TakenStationChip
              number={label}
              removeLabel={t("removeTaken", { number: label })}
              onRemove={() => {
                // The button goes with its station: the keyboard stays with the others.
                list.current?.focus();
                onRemove(id);
              }}
            />
          ) : (
            <StationChip number={label} />
          )}
        </li>
      ))}
    </ul>
  );
}
