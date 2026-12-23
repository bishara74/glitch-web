import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { AccountIcon } from "./icons";
import { LanguageSwitch } from "./LanguageSwitch";
import { Logo } from "./Logo";
import { SiteLinks } from "./SiteLinks";

/**
 * Phone: the mark, the language and the account. From `lg` up: the wordmark, the pages, the
 * language and "Sign in", as in Main-phone.dc.html and Desktop.dc.html.
 */
export async function SiteHeader() {
  const [locale, t] = await Promise.all([getLocale(), getTranslations("nav")]);
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 pt-3 lg:py-4.5">
      <Link href="/" className="-m-1 p-1 lg:-my-2 lg:py-2">
        <Logo locale={locale} name={t("home")} />
      </Link>
      <nav aria-label={t("label")} className="flex flex-wrap items-center gap-2 lg:gap-7">
        <SiteLinks
          links={[
            { href: "/", label: t("book") },
            { href: "/rewards", label: t("rewards") },
            { href: "/visit", label: t("visit") },
          ]}
        />
        <LanguageSwitch />
        <Link
          href="/account"
          className="edge grid min-h-11 min-w-11 place-items-center bg-surface-raised lg:type-text lg:bg-transparent lg:px-4.5 lg:inset-ring lg:inset-ring-line lg:hover:text-amber"
        >
          <AccountIcon className="lg:hidden" />
          <span className="sr-only lg:hidden">{t("account")}</span>
          <span className="max-lg:hidden">{t("signIn")}</span>
        </Link>
      </nav>
    </header>
  );
}
