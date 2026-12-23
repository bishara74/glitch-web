import { getTranslations } from "next-intl/server";
import { PageFrame } from "@/ui/PageFrame";
import { StationWall } from "./StationWall";

export default async function Home() {
  const t = await getTranslations("home");
  return (
    <PageFrame>
      <main className="grid flex-1 content-start gap-8 pt-4 pb-8 lg:grid-cols-[5fr_7fr] lg:content-center lg:items-center lg:gap-16 lg:pb-16">
        <div>
          <h1 className="type-hero text-balance">{t("title")}</h1>
          <p className="type-lead mt-3 font-semibold">{t("opensSoon")}</p>
          <p className="mt-1 max-w-[52ch] text-ink-muted">{t("place")}</p>
        </div>
        <StationWall />
      </main>
    </PageFrame>
  );
}
