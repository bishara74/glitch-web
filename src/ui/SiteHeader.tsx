import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { LanguageSwitch } from "./LanguageSwitch";

export async function SiteHeader() {
  const t = await getTranslations("nav");
  return (
    <header className="flex flex-wrap items-center justify-between gap-2 py-3 lg:py-5">
      <Link href="/" aria-label={t("home")} className="flex min-h-11 items-center">
        {/* Stands in for the logo until its file is in the project. */}
        <span lang="en" dir="ltr" className="type-headline">
          GLITCH
        </span>
      </Link>
      <LanguageSwitch />
    </header>
  );
}
