import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import { JobName } from "./JobName";

const shown = (locale: "ar" | "en", job: string) =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "ar" ? ar : en}>
      <JobName job={job} />
    </NextIntlClientProvider>,
  ).container.textContent;

describe("a job's name on the health page", () => {
  it.each([
    ["clock", "clockJob"],
    ["live", "liveJob"],
    ["holds", "holdsJob"],
    ["outbox", "outboxJob"],
    ["bookings", "bookingsJob"],
    ["visits", "visitsJob"],
  ] as const)("is in both languages for %s", (job, key) => {
    expect(shown("ar", job)).toBe(ar.admin[key]);
    expect(shown("en", job)).toBe(en.admin[key]);
  });

  it.each(["notify", "constructor"])("is %s itself when the page does not know it", (job) => {
    expect(shown("en", job)).toBe(job);
  });
});
