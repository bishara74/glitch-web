import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { signInCopy } from "@/features/account/buildSignInCopy";
import { readDetailsChoice } from "@/features/booking/detailsAddress";
import { DetailsFrame } from "@/features/booking/DetailsFrame";
import { DetailsLoading } from "@/features/booking/DetailsScreen";
import { LiveDetails } from "@/features/booking/LiveDetails";
import type { MapSnapshot } from "@/features/map/snapshot";
import { redirect } from "@/i18n/navigation";
import { serverEnv } from "@/lib/env";
import { detailsStart } from "@/server/booking/details";
import { readMapSnapshot } from "@/server/map/readSnapshot";

type Address = Record<string, string | string[] | undefined>;

/** "One last step": name, phone and PC login, for whoever books without a complete account. */
export default async function DetailsPage(props: { searchParams: Promise<Address> }) {
  const { details, book, counts } = await getMessages();
  return (
    <DetailsFrame>
      <NextIntlClientProvider messages={{ details, book, counts }}>
        <Suspense fallback={<DetailsLoading />}>
          <Details searchParams={props.searchParams} />
        </Suspense>
      </NextIntlClientProvider>
    </DetailsFrame>
  );
}

async function readOrNull(): Promise<MapSnapshot | null> {
  await connection();
  try {
    return await readMapSnapshot();
  } catch (error) {
    unstable_rethrow(error);
    return null; // readMapSnapshot has logged it.
  }
}

async function Details({ searchParams }: { searchParams: Promise<Address> }) {
  const given = await searchParams;
  const query = new URLSearchParams(
    Object.entries(given).flatMap(([key, value]) =>
      key === "sign_in" || value === undefined ? [] : [[key, String([value].flat()[0])]],
    ),
  );
  const [snapshot, start, locale, t] = await Promise.all([
    readOrNull(),
    detailsStart(),
    getLocale(),
    getTranslations("signIn"),
  ]);
  const choice = snapshot && readDetailsChoice(query, snapshot, new Date(snapshot.readAt));
  // The map says what is wrong: it can't be read, or that time or those seats are gone.
  if (!snapshot || !choice) return redirect({ href: `/book?${query}`, locale });
  const env = serverEnv();
  return (
    <LiveDetails
      query={query.toString()}
      start={start}
      choice={choice}
      bookingEnabled={snapshot.rules.bookingEnabled}
      signIn={{
        copy: signInCopy(t),
        captchaSiteKey: env.TURNSTILE_SITE_KEY,
        whatsappEnabled: env.WHATSAPP_OTP_ENABLED === "1",
      }}
    />
  );
}
