import { unstable_rethrow } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { BookingsLoading } from "@/features/account/bookings/BookingsLoading";
import { LiveBookings } from "@/features/account/bookings/LiveBookings";
import { customerBookings } from "@/server/booking/customer-bookings";
import { readMapSnapshot } from "@/server/map/readSnapshot";
import { PageFrame } from "@/ui/PageFrame";

/** The customer's bookings, coming and past. */
export default async function BookingsPage() {
  const [t, { myBookings, requestPage }] = await Promise.all([
    getTranslations("myBookings"),
    getMessages(),
  ]);
  return (
    <PageFrame>
      <NextIntlClientProvider messages={{ myBookings, requestPage }}>
        <Suspense fallback={<BookingsLoading label={t("loading")} />}>
          <Bookings />
        </Suspense>
      </NextIntlClientProvider>
    </PageFrame>
  );
}

/** For the center's clock. The page can do without it. */
async function readOffset() {
  try {
    return (await readMapSnapshot()).schedule.utcOffsetMinutes;
  } catch (error) {
    unstable_rethrow(error);
    return null; // readMapSnapshot has logged it.
  }
}

async function Bookings() {
  const answer = await customerBookings();
  return <LiveBookings answer={answer} utcOffsetMinutes={await readOffset()} />;
}
