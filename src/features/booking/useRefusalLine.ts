import { useLocale, useTranslations } from "next-intl";
import { stations } from "@/features/map/geometry";
import { countOf, leftToRight } from "@/i18n/format";
import type { Refused } from "./useBookingRequest";

/** The sentence above the Book button for a request that was not made. */
export function useRefusalLine(refused: Refused | null): string | null {
  const t = useTranslations("details.refused");
  const tBook = useTranslations("book");
  const locale = useLocale();
  if (!refused) return null;
  const { reason } = refused;
  // Signing up to book comes later. Until then the counter books.
  if (reason === "sign_in_needed" || reason === "details_needed") return tBook("opensSoon");
  const named = stations
    .filter(({ id }) => refused.stations.includes(id))
    .map(({ label }) => leftToRight(label));
  return t(reason, {
    stations: named.join(locale === "ar" ? "، " : ", "),
    ...countOf(named.length),
  });
}
