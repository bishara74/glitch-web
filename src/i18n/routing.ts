import { defineRouting } from "next-intl/routing";
import { defaultLocale, localeCookieName, locales } from "./locales";

export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: "always",
  // The phone's own language is never used.
  localeCookie: { name: localeCookieName, maxAge: 60 * 60 * 24 * 365, sameSite: "lax" },
});
