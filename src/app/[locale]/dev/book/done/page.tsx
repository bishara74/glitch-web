import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { paymentFor } from "@/features/booking/payment";
import { RequestLoading } from "@/features/booking/RequestLoading";
import { RequestScreen } from "@/features/booking/RequestScreen";
import { SiteHeader } from "@/ui/SiteHeader";
import { closedOnLiveSite, isLiveSite } from "../../closedOnLiveSite";
import { sampleOptions, sampleSnapshot } from "../sample";
import { sampleAnswer, sampleDoneOptions } from "./sample";

export function generateMetadata(): Metadata {
  return isLiveSite() ? {} : { title: "GLITCH booking request sample" };
}

type Address = Record<string, string | string[] | undefined>;

/**
 * The page of one request with sample data, as in /ar/dev/book/done?state=confirmed. `sample.ts`
 * lists the states.
 */
export default function RequestSamplePage({ searchParams }: { searchParams: Promise<Address> }) {
  closedOnLiveSite();
  return (
    <div className="mx-auto flex min-h-dvh max-w-340 flex-col page-room">
      <Suspense>
        <Sample searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Sample({ searchParams }: { searchParams: Promise<Address> }) {
  const { state, earlier } = sampleDoneOptions.parse(await searchParams);
  if (state === "loading") {
    const t = await getTranslations("requestPage");
    return <RequestLoading label={t("loading")} />;
  }
  const { requestPage, details } = await getMessages();
  const answer = sampleAnswer(state);
  const { prices } = sampleSnapshot(sampleOptions.parse({}));
  return (
    <NextIntlClientProvider messages={{ requestPage, details }}>
      <RequestScreen
        answer={answer}
        payment={answer.status === "ready" ? paymentFor(answer.request, prices) : null}
        utcOffsetMinutes={null}
        header={<SiteHeader />}
        isEarlier={earlier === "1"}
      />
    </NextIntlClientProvider>
  );
}
