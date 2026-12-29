"use client";

import type { FindRequestResult } from "@/features/booking/createBookingTypes";
import { useLocale } from "next-intl";
import type { ComponentProps } from "react";
import { BookView } from "@/features/booking/BookView";
import { findByFetch, reachSite } from "@/features/booking/connection";
import { useOwnHold } from "@/features/booking/useOwnHold";
import type { CreateBookingResult } from "@/features/booking/createBookingTypes";
import { getPathname, useRouter } from "@/i18n/navigation";

export type SampleAnswer =
  | Extract<CreateBookingResult, { ok: false }>["reason"]
  | "sent"
  | "found"
  | "lost"
  | "hang"
  | "wire";

type SampleBookingProps = Omit<
  ComponentProps<typeof BookView>,
  "book" | "find" | "reach" | "onSent" | "onNeedsDetails"
> & {
  /** What pressing Book answers here, where nothing is sent anywhere. */
  answer: SampleAnswer;
  /** The stations the answer names. */
  named: string[];
  finds?: "found" | "none";
  isCutOff?: boolean;
};

/** Nothing is held here, so there is nothing to let go. */
const release = async () => {};
/** An earlier request of this tab, sent signed in. */
const signedOut: FindRequestResult = { status: "unavailable", signIn: true };

/** The addresses a browser test stands in for. Nothing of ours answers the first. */
async function sendOverTheWire(): Promise<CreateBookingResult> {
  await fetch("/dev/book/send", { method: "POST" });
  return { ok: true, id: "sample" };
}

const unreachable = async () => false;

export function SampleBooking({ answer, named, finds, isCutOff, ...view }: SampleBookingProps) {
  const router = useRouter();
  const locale = useLocale();
  const own = useOwnHold(view.snapshot, release);
  return (
    <BookView
      {...view}
      {...own}
      book={async () => {
        if (answer === "wire") return sendOverTheWire();
        if (answer === "lost") throw new TypeError("Failed to fetch");
        if (answer === "hang") return new Promise<never>(() => {});
        if (answer === "sent" || answer === "found") return { ok: true, id: "sample" };
        return {
          ok: false,
          reason: answer,
          stations: named,
          ...(answer === "request_waiting" && { waitingId: "sample" }),
        };
      }}
      find={async (key) => {
        if (answer === "wire") return findByFetch(key);
        if (finds === "none") return { status: "none" };
        if (finds === "found" || answer === "found") return { status: "found", id: "sample" };
        return answer === "lost" || answer === "hang" ? { status: "unavailable" } : signedOut;
      }}
      reach={isCutOff ? unreachable : answer === "wire" ? reachSite : undefined}
      onNeedsDetails={(query, byLoad) => {
        const href = `/dev/book/signup?${query}`;
        if (byLoad) window.location.assign(getPathname({ href, locale }));
        else router.push(href);
      }}
      onSent={(_id, isEarlier, byLoad) => {
        const href = `/dev/book/done?state=waiting${isEarlier ? "&earlier=1" : ""}`;
        if (byLoad) window.location.assign(getPathname({ href, locale }));
        else router.push(href);
      }}
    />
  );
}
