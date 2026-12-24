"use client";

import { useLocale, useTranslations } from "next-intl";
import type { MapSnapshot } from "@/features/map/snapshot";
import { stations, type StationId } from "@/features/map/geometry";
import { isLit, zoneOf, type MapFilter } from "@/features/map/looks";
import type { StationStates } from "@/features/map/stationState";
import { countOf, formatDayName, formatMoney, formatTimeRange } from "@/i18n/format";
import { businessDay, utcNoon } from "@/lib/time";
import type { BookingWindow } from "./slots";

interface SummaryInput {
  snapshot: MapSnapshot;
  now: Date;
  filter: MapFilter;
  picks: readonly StationId[];
  states: StationStates;
  /** The window the map shows for the picks or the filter; null when the day has none left. */
  window: BookingWindow | null;
  /** True when the day button does not already say when the window is. */
  isCustom: boolean;
}

const stationsOf = (ids: readonly StationId[]) =>
  ids.flatMap((id) => stations.find((station) => station.id === id) ?? []);

/** The two lines beside the main button, in the words of Main-phone.dc.html. */
export function useSummary(input: SummaryInput): { title: string; line: string } {
  const { snapshot, now, filter, picks, states, window, isCustom } = input;
  const t = useTranslations("book");
  const tCounts = useTranslations("counts");
  const tPrice = useTranslations("price");
  const tDays = useTranslations("days");
  const locale = useLocale();
  const isFiltered = filter.device !== null || filter.tier !== null;

  const picked = stationsOf(picks).sort((a, b) =>
    a.label.localeCompare(b.label, "en", { numeric: true }),
  );
  const first = picked[0];

  if (first) {
    const { device } = zoneOf(first);
    const count = countOf(picked.length);
    const title =
      device === "race"
        ? t("racingPicked")
        : t("picked", {
            stations: tCounts(device === "ps5" ? "consoles" : "stations", count),
          });
    // Of the zones picked from, the one that was picked first gives the price.
    const price = snapshot.prices[zoneOf(stationsOf(picks)[0] ?? first).id];
    const amount = { price: formatMoney(price.ils, locale) };
    const cost =
      price.unit === "person-hour" ? tPrice("hourly", amount) : tPrice("halfHour", amount);
    const labels = picked.map(({ label }) => label).join(locale === "ar" ? "، " : ", ");
    // The marks keep the dot between the two in its Arabic place.
    const dot = locale === "ar" ? "\u200f · \u200f" : " · ";
    return { title, line: `${labels}${dot}${cost}` };
  }

  const title = isFiltered ? t("nonePicked") : t("whatToPlay");
  if (!window) return { title, line: t("noTimes") };
  const isFull =
    isFiltered &&
    !stations.some(
      (station) => isLit(zoneOf(station), filter) && states[station.id].kind === "free",
    );
  if (isFull) return { title, line: t("nothingFree") };

  const line = isFiltered ? t("tapFree") : t("chooseType");
  if (!isCustom) return { title, line };
  const day = formatDayName(businessDay(window.start, snapshot.schedule), {
    now: utcNoon(businessDay(now, snapshot.schedule)),
    locale,
    t: tDays,
  });
  const range = formatTimeRange(window.start, window.end, snapshot.schedule);
  return { title, line: `${day} ${range} · ${line}` };
}
