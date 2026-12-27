import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { signInCopy } from "@/features/account/buildSignInCopy";
import { readDetailsChoice } from "@/features/booking/detailsAddress";
import { DetailsFrame } from "@/features/booking/DetailsFrame";
import { DetailsLoading } from "@/features/booking/DetailsScreen";
import { redirect } from "@/i18n/navigation";
import { closedOnLiveSite, isLiveSite } from "../../closedOnLiveSite";
import { sampleOptions, sampleSnapshot, sampleTime } from "../sample";
import { sampleDetailsOptions, sampleSignedIn } from "./sample";
import { SampleDetails } from "./SampleDetails";

export function generateMetadata(): Metadata {
  return isLiveSite() ? {} : { title: "GLITCH booking details sample" };
}

type Address = Record<string, string | string[] | undefined>;

/** The seats of the approved booking sheet, when the address names none. */
const drawn = "d=pc&t=vip&s=20,21,22&at=20:00&len=120";

/**
 * "One last step" with no database and no sign-in, as in /ar/dev/book/signup?who=in or
 * ?answer=unavailable. `sample.ts` lists the states. Google and the email code are the real ones.
 */
export default function DetailsSamplePage(props: { searchParams: Promise<Address> }) {
  closedOnLiveSite();
  return (
    <DetailsFrame>
      <Suspense>
        <Sample searchParams={props.searchParams} />
      </Suspense>
    </DetailsFrame>
  );
}

async function Sample({ searchParams }: { searchParams: Promise<Address> }) {
  const given = await searchParams;
  const options = sampleDetailsOptions.parse(given);
  const query = new URLSearchParams(
    Object.entries(given).flatMap(([key, value]) =>
      value === undefined || key === "sign_in" ? [] : [[key, String([value].flat()[0])]],
    ),
  );
  if (!query.has("s")) new URLSearchParams(drawn).forEach((value, key) => query.set(key, value));
  const snapshotOptions = sampleOptions.parse(Object.fromEntries(query));
  const snapshot = sampleSnapshot(snapshotOptions);
  const choice = readDetailsChoice(query, snapshot, sampleTime(snapshotOptions.desk));
  const [{ details, book, counts }, t, locale] = await Promise.all([
    getMessages(),
    getTranslations("signIn"),
    getLocale(),
  ]);
  if (!choice) return redirect({ href: `/dev/book?${query}`, locale });
  return (
    <NextIntlClientProvider messages={{ details, book, counts }}>
      {options.state === "loading" ? (
        <DetailsLoading />
      ) : (
        <SampleDetails
          options={options}
          query={query.toString()}
          start={{
            signedIn: options.who === "in" ? sampleSignedIn : null,
            needsLogin: options.login !== "0",
          }}
          choice={choice}
          bookingEnabled={snapshot.rules.bookingEnabled}
          signIn={{
            copy: signInCopy(t),
            captchaSiteKey: "",
            whatsappEnabled: options.wa === "1",
          }}
        />
      )}
    </NextIntlClientProvider>
  );
}
