import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { notFound } from "next/navigation";
import * as rootParams from "next/root-params";
import { timeZone } from "./format";
import { routing } from "./routing";

/**
 * Pages take the language from the address. Server Actions and Route Handlers have no root params:
 * there, pass it on, as in `getTranslations({ locale })`.
 */
export default getRequestConfig(async ({ locale: given }) => {
  const locale: unknown = given ?? (await rootParams.locale());
  if (!hasLocale(routing.locales, locale)) notFound();

  const { default: messages } =
    locale === "ar"
      ? await import("../../messages/ar.json")
      : await import("../../messages/en.json");
  return { locale, messages, timeZone };
});
