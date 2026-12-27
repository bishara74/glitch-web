import { useLocale, useTranslations } from "next-intl";
import { stations } from "@/features/map/geometry";
import { countOf, leftToRight } from "@/i18n/format";
import type { Refused } from "./useBookingRequest";

/** The sentence above the Book button for a request that was not made. */
export function useRefusalLine(refused: Refused | null): string | null {
  const t = useTranslations("details.refused");
  const locale = useLocale();
  if (!refused) return null;
  const { reason } = refused;
  // Said at the fields, or answered by asking for the details.
  if (reason === "invalid_details") return null;
  if (reason === "sign_in_needed" || reason === "details_needed") return null;
  const named = stations
    .filter(({ id }) => (refused.stations as string[]).includes(id))
    .map(({ label }) => leftToRight(label));
  const signIn = "signIn" in refused && refused.signIn;
  return t(signIn ? "checking_signed_in" : reason, {
    stations: named.join(locale === "ar" ? "، " : ", "),
    ...countOf(named.length),
  });
}
