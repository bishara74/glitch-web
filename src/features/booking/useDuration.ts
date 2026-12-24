import { useTranslations } from "next-intl";
import { countOf } from "@/i18n/format";

/** نص ساعة، ساعة ونص، ساعتين · 30 min, 1.5 hours, 2 hours */
export function useDuration(): (minutes: number) => string {
  const t = useTranslations("counts");
  return (minutes) => {
    const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
    if (rest === 0) return t("hours", countOf(hours));
    if (minutes === 30) return t("halfHour");
    if (rest === 30) return t("hoursAndHalf", countOf(hours));
    return t("minutes", countOf(minutes));
  };
}
