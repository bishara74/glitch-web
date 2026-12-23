import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cut } from "@/ui/cut";
import { PageFrame } from "@/ui/PageFrame";

export default async function NotFound() {
  const t = await getTranslations("notFound");
  return (
    <PageFrame>
      <main className="flex flex-1 flex-col items-start justify-center gap-8 pt-4 pb-16">
        {/* Three stations that are taken: the hatch means "not this one" on the map too. */}
        <div aria-hidden="true" lang="en" dir="ltr" className="flex gap-2 lg:gap-3">
          {["4", "0", "4"].map((digit, index) => (
            <span
              key={index}
              className="type-hero grid size-20 place-items-center rounded-1 bg-[repeating-linear-gradient(135deg,var(--color-hatch)_0_2px,transparent_2px_7px)] inset-ring inset-ring-hatch lg:size-28"
            >
              {digit}
            </span>
          ))}
        </div>
        <div>
          <h1 className="type-headline text-balance">{t("title")}</h1>
          <p className="mt-1 text-ink-muted">{t("body")}</p>
        </div>
        <Link
          href="/"
          className={`type-action press grid min-h-13 place-items-center bg-amber px-6 py-3 text-on-amber ${cut("md")}`}
        >
          {t("home")}
        </Link>
      </main>
    </PageFrame>
  );
}
