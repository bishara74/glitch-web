import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminAccess, AdminFrame, AdminLoading, jobTime } from "@/features/admin/AdminFrame";
import { stationsPageData } from "@/features/admin/data";
import { StationTable } from "@/features/admin/StationTable";

async function StationsScreen() {
  const [result, t, locale] = await Promise.all([
    stationsPageData(),
    getTranslations("admin"),
    getLocale(),
  ]);
  if (result.status !== "ready")
    return (
      <AdminAccess
        active="stations"
        signedIn={result.status === "denied" && result.signedIn}
        unavailable={result.status === "unavailable"}
      />
    );
  const { data, role } = result;
  const rows = data.stations.map((station) => {
    const zone = data.zones.find((zone) => zone.id === station.zone_id);
    const clock = data.utcOffsetMinutes;
    const blocks = data.blocks.filter((block) => block.station_id === station.id);
    return {
      station,
      zoneName: zone ? (locale === "ar" ? zone.name_ar : zone.name_en) : station.zone_id,
      block:
        blocks
          .map(({ ends_at }) =>
            t("blockUntil", { time: jobTime(ends_at, locale, clock, t("never")) }),
          )
          .join(" · ") || t("noBlocks"),
      editLabel: t("editStation", { station: station.label }),
      confirmTitle: t("confirmTitle", { station: station.label }),
      confirmBody: t("confirmBody", { station: station.label }),
    };
  });
  return (
    <AdminFrame active="stations" {...data}>
      <StationTable
        rows={rows}
        devices={data.devices}
        owner={role === "owner"}
        labels={{
          station: t("station"),
          zone: t("zone"),
          device: t("device"),
          status: t("stationStatus"),
          blocks: t("blocks"),
          edit: t("edit"),
          linked: t("linked"),
          unlinked: t("unlinked"),
          missing: t("missing"),
          inactive: t("inactive"),
          active: t("active"),
          readOnly: t("readOnly"),
          empty: t("emptyStations"),
          unlinkedStations: t("unlinkedStations"),
        }}
        editorLabels={{
          device: t("device"),
          active: t("active"),
          unlinked: t("unlinked"),
          missing: t("missing"),
          close: t("close"),
          save: t("save"),
          confirm: t("confirm"),
          cancel: t("cancel"),
          offline: t("offline"),
          results: {
            saved: t("saved"),
            forbidden: t("forbidden"),
            invalid: t("invalid"),
            changed: t("changed"),
            taken: t("taken"),
            incompatible: t("incompatible"),
            unavailable: t("saveError"),
          },
        }}
      />
    </AdminFrame>
  );
}

export default function StationsPage() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <StationsScreen />
    </Suspense>
  );
}
