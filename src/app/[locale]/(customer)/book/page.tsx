import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { BookError } from "@/features/booking/BookError";
import { BookScreen } from "@/features/booking/BookScreen";
import { LiveBooking } from "@/features/booking/LiveBooking";
import type { MapSnapshot } from "@/features/map/snapshot";
import { readMapSnapshot } from "@/server/map/readSnapshot";

/** The booking page, which is also the home page. */
export default function BookPage() {
  return <BookScreen content={(heading) => <Booking heading={heading} />} />;
}

async function readOrNull(): Promise<MapSnapshot | null> {
  // Outside the try: this is how a prerender is told to stop here.
  await connection();
  try {
    return await readMapSnapshot();
  } catch (error) {
    unstable_rethrow(error);
    return null; // readMapSnapshot has logged it.
  }
}

async function Booking({ heading }: { heading: ReactNode }) {
  const snapshot = await readOrNull();
  if (snapshot) return <LiveBooking initial={snapshot} heading={heading} />;
  const t = await getTranslations("book");
  return <BookError heading={heading} message={t("loadError")} retry={t("retry")} />;
}
