import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { BookingsLoading } from "@/features/account/bookings/BookingsLoading";
import { PageFrame } from "@/ui/PageFrame";
import { closedOnLiveSite, isLiveSite } from "../../closedOnLiveSite";
import { sampleBookings, sampleBookingsOptions } from "./sample";
import { SampleBookings } from "./SampleBookings";

export function generateMetadata(): Metadata {
  return isLiveSite() ? {} : { title: "GLITCH my bookings sample" };
}

type Address = Record<string, string | string[] | undefined>;

/** "My bookings" with sample data, as in /ar/dev/account/bookings?state=guest. */
export default function BookingsSamplePage({ searchParams }: { searchParams: Promise<Address> }) {
  closedOnLiveSite();
  return (
    <PageFrame>
      <Suspense>
        <Sample searchParams={searchParams} />
      </Suspense>
    </PageFrame>
  );
}

async function Sample({ searchParams }: { searchParams: Promise<Address> }) {
  const { state, cancel, forget } = sampleBookingsOptions.parse(await searchParams);
  if (state === "loading") {
    const t = await getTranslations("myBookings");
    return <BookingsLoading label={t("loading")} />;
  }
  const { myBookings, requestPage } = await getMessages();
  return (
    <NextIntlClientProvider messages={{ myBookings, requestPage }}>
      <SampleBookings
        key={`${state}-${cancel}-${forget}`}
        answer={sampleBookings(state)}
        cancel={cancel}
        forget={forget}
      />
    </NextIntlClientProvider>
  );
}
