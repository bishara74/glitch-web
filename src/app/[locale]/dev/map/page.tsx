import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { closedOnLiveSite, isLiveSite } from "../closedOnLiveSite";
import { readAddress, type Address } from "./address";
import { MapDemo } from "./MapDemo";

export function generateMetadata(): Metadata {
  return isLiveSite() ? {} : { title: "GLITCH floor map" };
}

/**
 * The floor map with the sample data of the approved pictures. The address picks the state, as in
 * /ar/dev/map?d=pc&t=vip&s=20,21,22&w=358&h=498 (address.ts, here and in the map's folder).
 */
export default async function MapPage({ searchParams }: { searchParams: Promise<Address> }) {
  closedOnLiveSite();
  const t = await getTranslations("map");
  const { map } = await getMessages();
  return (
    <main>
      <h1 className="sr-only">{t("label")}</h1>
      <NextIntlClientProvider messages={{ map }}>
        <Suspense>
          <SampleMap searchParams={searchParams} />
        </Suspense>
      </NextIntlClientProvider>
    </main>
  );
}

async function SampleMap({ searchParams }: { searchParams: Promise<Address> }) {
  return <MapDemo {...readAddress(await searchParams)} />;
}
