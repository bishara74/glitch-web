import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { dayOf, formatDate, formatTime } from "@/i18n/format";
import { ButtonLink } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import { Loading, Skeleton } from "@/ui/Skeleton";
import { AdminNav } from "./AdminNav";
import { AdminStatus, RefreshButton } from "./AdminStatus";
import { StaffSignIn } from "./StaffSignIn";
import type { Locale } from "@/i18n/locales";

export function jobTime(
  value: string | null,
  locale: Locale,
  utcOffsetMinutes: number | null,
  never: string,
): string {
  if (!value) return never;
  const moment = new Date(value);
  const clock = { utcOffsetMinutes };
  return `${formatDate(dayOf(moment, clock), locale)} · ${formatTime(moment, clock)}`;
}

type AdminPage = "requests" | "stations" | "health";

/** The admin's menu, the page's heading and its content. */
export async function AdminShell({ active, children }: { active: AdminPage; children: ReactNode }) {
  const t = await getTranslations("admin");
  return (
    <div className="flex flex-col gap-4 py-4 lg:flex-row lg:gap-7">
      <AdminNav
        active={active}
        labels={{
          menu: t("menu"),
          close: t("close"),
          requests: t("requests"),
          stations: t("stations"),
          health: t("health"),
        }}
      />
      <main className="grid min-w-0 flex-1 grid-cols-1 content-start gap-5">
        <h1 className="type-display hyphens-auto break-words">{t(active)}</h1>
        {children}
      </main>
    </div>
  );
}

/** A page of station data: the shell, and how old the live data is. */
export async function AdminFrame({
  active,
  liveAt,
  asOf,
  utcOffsetMinutes,
  children,
}: {
  active: AdminPage;
  liveAt: string | null;
  asOf: string;
  utcOffsetMinutes: number | null;
  children: ReactNode;
}) {
  const [t, locale] = await Promise.all([getTranslations("admin"), getLocale()]);
  return (
    <AdminShell active={active}>
      <AdminStatus
        liveAt={liveAt}
        asOf={asOf}
        lastSync={t("lastSync", { time: jobTime(liveAt, locale, utcOffsetMinutes, t("never")) })}
        labels={{
          stale: t("stale"),
          fresh: t("fresh"),
          offline: t("offline"),
          refresh: t("refresh"),
        }}
      />
      {children}
    </AdminShell>
  );
}

export async function AdminLoading() {
  const t = await getTranslations("admin");
  return (
    <main className="py-4">
      <Loading label={t("loading")}>
        <Skeleton className="mb-6 h-11 w-64" />
        <CutCard className="grid gap-4">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </CutCard>
      </Loading>
    </main>
  );
}

export async function AdminAccess({
  active,
  signedIn,
  unavailable = false,
}: {
  active: AdminPage;
  signedIn?: boolean;
  unavailable?: boolean;
}) {
  const [t, locale, auth] = await Promise.all([
    getTranslations("admin"),
    getLocale(),
    getTranslations("signIn"),
  ]);
  return (
    <main className="mx-auto w-full max-w-110 py-10">
      <CutCard className="grid gap-4">
        <h1 className="type-title">{unavailable ? t("unavailableTitle") : t("staffOnly")}</h1>
        <p className="text-ink-muted">{unavailable ? t("unavailableBody") : t("staffBody")}</p>
        {!unavailable && !signedIn && (
          <StaffSignIn
            next={`/${locale}/admin/${active}`}
            label={t("googleSignIn")}
            errorText={t("signInError")}
            offlineText={t("offline")}
            browserCopy={{
              browserTitle: auth("browserTitle"),
              browserMenu: auth("browserMenu"),
              browserChoose: auth("browserChoose"),
              browserCopy: auth("browserCopy"),
            }}
          />
        )}
        {unavailable ? (
          <RefreshButton label={t("retry")} offlineLabel={t("offline")} />
        ) : (
          <ButtonLink kind="secondary" href="/">
            {t("home")}
          </ButtonLink>
        )}
      </CutCard>
    </main>
  );
}
