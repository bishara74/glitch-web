import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { AdminAccess, AdminLoading, AdminShell } from "@/features/admin/AdminFrame";
import { PageFrame } from "@/ui/PageFrame";
import { closedOnLiveSite, isLiveSite } from "../closedOnLiveSite";
import { sampleOptions, sampleRequests } from "./sample";
import { SampleRequests } from "./SampleRequests";

export function generateMetadata(): Metadata {
  return isLiveSite() ? {} : { title: "GLITCH booking requests sample" };
}

type Address = Record<string, string | string[] | undefined>;

/**
 * The staff's booking requests with made-up people and no sign-in, as in
 * /ar/dev/requests?state=clash or ?answer=sending.
 */
export default function RequestsSamplePage({ searchParams }: { searchParams: Promise<Address> }) {
  closedOnLiveSite();
  return (
    <PageFrame>
      <Suspense fallback={<AdminLoading />}>
        <Sample searchParams={searchParams} />
      </Suspense>
    </PageFrame>
  );
}

async function Sample({ searchParams }: { searchParams: Promise<Address> }) {
  // The sample counts from now.
  await connection();
  const { state, answer } = sampleOptions.parse(await searchParams);
  if (state === "loading") return <AdminLoading />;
  if (state === "denied" || state === "signedout")
    return <AdminAccess active="requests" signedIn={state === "denied"} />;
  const [{ admin, requestsPage, days, counts }, ar, en] = await Promise.all([
    getMessages(),
    getMessages({ locale: "ar" }),
    getMessages({ locale: "en" }),
  ]);
  const words = { ar: ar.staffMessage, en: en.staffMessage };
  return (
    <AdminShell active="requests">
      <NextIntlClientProvider messages={{ admin, requestsPage, days, counts }}>
        {state === "error" ? (
          <SampleRequests data={null} words={words} />
        ) : (
          <SampleRequests data={sampleRequests(state, new Date())} answer={answer} words={words} />
        )}
      </NextIntlClientProvider>
    </AdminShell>
  );
}
