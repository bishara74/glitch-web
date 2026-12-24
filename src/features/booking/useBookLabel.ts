import { useTranslations } from "next-intl";
import { deviceOf } from "@/features/map/choices";
import type { StationId } from "@/features/map/geometry";
import { countOf } from "@/i18n/format";

/** What the panel's main button says for this selection. */
export function useBookLabel(picks: readonly StationId[]): string {
  const t = useTranslations("details");
  const tCounts = useTranslations("counts");
  const [first] = picks;
  const device = first && deviceOf(first);
  if (device === "race") return t("bookWheel");
  const isConsole = device === "ps5";
  if (picks.length === 1) return t(isConsole ? "bookOneConsole" : "bookOneStation");
  const stations = tCounts(isConsole ? "consoles" : "stations", countOf(picks.length));
  return t("bookCount", { stations });
}
