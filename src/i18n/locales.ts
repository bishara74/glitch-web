export const locales = ["ar", "en"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "ar";

export function isLocale(value: string): value is Locale {
  return locales.some((locale) => locale === value);
}

export function directionOf(locale: Locale): "rtl" | "ltr" {
  return locale === "ar" ? "rtl" : "ltr";
}

/** Holds the language the reader chose. The switch writes it, src/proxy.ts reads it. */
export const localeCookieName = "NEXT_LOCALE";
