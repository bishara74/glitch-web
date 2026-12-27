import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { LanguageSwitch } from "@/ui/LanguageSwitch";
import { Logo } from "@/ui/Logo";

/**
 * Around the details screen. The phone's pictures have no site header; a wide screen keeps the
 * logo and the language, and no second way to sign in.
 */
export async function DetailsFrame({ children }: { children: ReactNode }) {
  const [locale, t] = await Promise.all([getLocale(), getTranslations("nav")]);
  return (
    <div className="flex min-h-dvh flex-col pt-[env(safe-area-inset-top)]">
      <header className="mx-auto flex w-full max-w-340 items-center justify-between px-8 py-4.5 max-lg:hidden">
        <Link href="/" className="-m-1 p-1">
          <Logo locale={locale} name={t("home")} />
        </Link>
        <LanguageSwitch />
      </header>
      <main className="flex grow flex-col">{children}</main>
    </div>
  );
}
