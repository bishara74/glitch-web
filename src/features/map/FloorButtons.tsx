"use client";

import { useTranslations } from "next-intl";
import type { MapView } from "./camera";
import type { Zone } from "./geometry";

interface FloorButtonsProps {
  view: MapView;
  onFloor: (floor: Zone["floor"] | null) => void;
  /** Where the group stands. */
  className?: string;
}

const floors = [
  { floor: null, view: "center", name: "wholeCenter" },
  { floor: 0, view: 0, name: "floorGroundShort" },
  { floor: 1, view: 1, name: "floorFirstShort" },
] as const;

/**
 * A phone's floor buttons, over the foot of the map: put them in a positioned box as large as it.
 * None is pressed while the camera is on the lit zones. The canvas draws them 40px high, so the
 * area that takes a press reaches 2px further up and down, to 44px.
 */
export function FloorButtons({
  view,
  onFloor,
  className = "absolute start-0 bottom-2",
}: FloorButtonsProps) {
  const t = useTranslations("map");
  return (
    <div
      role="group"
      aria-label={t("floors")}
      data-floors
      className={`edge flex flex-wrap gap-0.5 bg-night/92 p-0.5 inset-ring inset-ring-metal ${className}`}
    >
      {floors.map((option) => (
        <button
          key={option.name}
          type="button"
          aria-pressed={view === option.view}
          onClick={() => onFloor(option.floor)}
          className="type-tab press selectable relative min-h-10 cursor-pointer px-2.5 whitespace-nowrap text-(--map-number-taken) after:absolute after:inset-x-0 after:-inset-y-0.5 aria-pressed:bg-white aria-pressed:text-night"
        >
          {t(option.name)}
        </button>
      ))}
    </div>
  );
}
