import { useTranslations } from "next-intl";

/** The jobs of the tick by the name they report under, and the words for each. */
const names = new Map(
  Object.entries({
    clock: "clockJob",
    live: "liveJob",
    holds: "holdsJob",
    outbox: "outboxJob",
    bookings: "bookingsJob",
    visits: "visitsJob",
  } as const),
);

/** A job's name in the page's language. A job this page does not know shows its own. */
export function JobName({ job }: { job: string }) {
  const t = useTranslations("admin");
  const key = names.get(job);
  return key ? t(key) : <bdi>{job}</bdi>;
}
