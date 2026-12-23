import type messages from "../../messages/ar.json";
import type { Locale } from "./locales";

/** Types every message key: a key that is not in messages/ar.json fails the type check. */
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages;
  }
}
