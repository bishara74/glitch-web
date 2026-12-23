import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { FloorMap } from "@/features/map/FloorMap";
import { closedOnLiveSite, isLiveSite } from "../closedOnLiveSite";
import { readAddress, type Address } from "./address";

export function generateMetadata(): Metadata {
  return isLiveSite() ? {} : { title: "GLITCH floor map" };
}

/**
 * The floor map with the sample data of the approved pictures. The address picks the state, as in
 * /ar/dev/map?d=pc&t=vip&s=20,21,22&w=358&h=498 (address.ts lists all of it).
 */
export default async function MapPage({ searchParams }: { searchParams: Promise<Address> }) {
  closedOnLiveSite();
  const t = await getTranslations("map");
  return (
    <main>
      <h1 className="sr-only">{t("label")}</h1>
      <Suspense>
        <SampleMap searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function SampleMap({ searchParams }: { searchParams: Promise<Address> }) {
  const { onCard, ...map } = readAddress(await searchParams);
  return (
    <div className={`w-max p-4 ${onCard ? "bg-surface" : ""}`}>
      <div data-map>
        <FloorMap {...map} />
      </div>
    </div>
  );
}
