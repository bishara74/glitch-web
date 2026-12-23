"use client";

import { useTranslations } from "next-intl";
import { Segmented } from "@/ui/Segmented";
import type { MapFilter } from "./looks";

interface MapFiltersProps extends MapFilter {
  onDevice: (device: MapFilter["device"]) => void;
  onTier: (tier: MapFilter["tier"]) => void;
}

/* The canvas: buttons 6px from their words on a phone; 84px wide or more on a desktop. */
const option = "px-1.5 lg:flex-none lg:min-w-21 lg:px-4";

/**
 * Device and zone type. On a phone they share the row 1.45 to 1. Their widest words and their gap
 * need a little under 300px, so a 320px phone puts them on two rows.
 */
export function MapFilters({ device, tier, onDevice, onTier }: MapFiltersProps) {
  const t = useTranslations("map");
  return (
    <div data-filters className="flex flex-wrap gap-2">
      <Segmented
        label={t("device")}
        options={[
          { value: "pc", label: "PC" },
          { value: "ps5", label: "PS5" },
          { value: "race", label: t("zoneNames.racing") },
        ]}
        value={device}
        onChange={onDevice}
        clearable
        clearHint={t("clearHint")}
        className="flex-[1.45_1_10.6875rem] lg:flex-none"
        optionClassName={option}
      />
      <Segmented
        label={t("zone")}
        options={[
          { value: "regular", label: t("regular") },
          { value: "vip", label: "VIP" },
        ]}
        value={tier}
        onChange={onTier}
        clearable
        clearHint={t("clearHint")}
        disabled={device === "race"}
        className="flex-[1_1_7.5rem] lg:flex-none"
        optionClassName={option}
      />
    </div>
  );
}
