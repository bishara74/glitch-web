import { getLocale, getTranslations } from "next-intl/server";
import { CutCard } from "@/ui/CutCard";
import { jobTime } from "./AdminFrame";
import type { HealthData } from "./data";
import { unlinkedDevices } from "./inventory";

export async function HealthTables({ data }: { data: HealthData }) {
  const [t, locale] = await Promise.all([getTranslations("admin"), getLocale()]);
  const unlinked = unlinkedDevices(data.stations, data.devices);
  const stamp = (time: string | null) =>
    time ? (
      <time dateTime={time}>{jobTime(time, locale, data.utcOffsetMinutes, t("never"))}</time>
    ) : (
      t("never")
    );
  const jobs = { clock: t("clockJob"), live: t("liveJob") };
  const kind = { pc: t("pc"), ps5: t("ps5"), race: t("race"), other: t("other") };
  return (
    <>
      <CutCard as="section" aria-labelledby="job-title" className="grid gap-3">
        <h2 id="job-title" className="type-title">
          {t("jobs")}
        </h2>
        {data.jobs.length === 0 ? (
          <p className="text-ink-muted">{t("emptyJobs")}</p>
        ) : (
          <div
            className="max-h-[65dvh] overflow-auto"
            role="region"
            aria-label={t("jobs")}
            tabIndex={0}
          >
            <table className="w-full min-w-125 border-separate border-spacing-0">
              <thead className="sticky top-0 z-10 bg-surface-raised type-label">
                <tr className="*:p-3 *:text-start">
                  <th scope="col">{t("job")}</th>
                  <th scope="col">{t("lastRun")}</th>
                  <th scope="col">{t("lastSuccess")}</th>
                  <th scope="col">{t("jobStatus")}</th>
                </tr>
              </thead>
              <tbody>
                {data.jobs.map((job) => (
                  <tr key={job.job} className="*:border-b *:border-line-quiet *:px-3 *:py-3">
                    <th scope="row" className="text-start">
                      {job.job === "clock" || job.job === "live" ? (
                        jobs[job.job]
                      ) : (
                        <bdi>{job.job}</bdi>
                      )}
                    </th>
                    <td className="type-number">{stamp(job.last_run_at)}</td>
                    <td className="type-number">{stamp(job.last_ok_at)}</td>
                    <td className="max-w-72 break-words">
                      {job.last_error ? (
                        <div className="border-s-2 border-danger ps-2">
                          <p>{t("failed")}</p>
                          <p className="type-note text-ink-muted">
                            <bdi>{job.last_error}</bdi>
                          </p>
                        </div>
                      ) : (
                        <p>{job.last_ok_at ? t("successful") : t("never")}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CutCard>
      <CutCard as="section" aria-labelledby="devices-title" className="grid gap-3">
        <h2 id="devices-title" className="type-title">
          {t("unlinkedDevices")}
        </h2>
        {unlinked.length === 0 ? (
          <p className="text-ink-muted">{t("noUnlinked")}</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {unlinked.map((device) => (
              <li
                key={`${device.kind}-${device.uuid}`}
                className="grid min-h-12 gap-1 border border-line p-3"
              >
                <bdi className="break-words">{device.name}</bdi>
                <span className="type-note text-ink-muted">{kind[device.kind]}</span>
              </li>
            ))}
          </ul>
        )}
      </CutCard>
    </>
  );
}
