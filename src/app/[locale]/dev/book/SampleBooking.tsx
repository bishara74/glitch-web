"use client";

import type { FindRequestResult } from "@/features/booking/createBookingTypes";
import { useLocale } from "next-intl";
import type { ComponentProps } from "react";
import { BookView } from "@/features/booking/BookView";
import { useOwnHold } from "@/features/booking/useOwnHold";
import type { CreateBookingResult } from "@/features/booking/createBookingTypes";
import { getPathname, useRouter } from "@/i18n/navigation";

export type SampleAnswer = Extract<CreateBookingResult, { ok: false }>["reason"] | "sent" | "found";

type SampleBookingProps = Omit<
  ComponentProps<typeof BookView>,
  "book" | "find" | "onSent" | "onNeedsDetails"
> & {
  /** What pressing Book answers here, where nothing is sent anywhere. */
  answer: SampleAnswer;
  /** The stations the answer names. */
  named: string[];
};

/** Nothing is held here, so there is nothing to let go. */
const release = async () => {};
/** An earlier request of this tab, sent signed in. */
const signedOut: FindRequestResult = { status: "unavailable", signIn: true };

export function SampleBooking({ answer, named, ...view }: SampleBookingProps) {
  const router = useRouter();
  const locale = useLocale();
  const own = useOwnHold(view.snapshot, release);
  return (
    <BookView
      {...view}
      {...own}
      book={async () =>
        answer === "sent" || answer === "found"
          ? { ok: true, id: "sample" }
          : {
              ok: false,
              reason: answer,
              stations: named,
              ...(answer === "request_waiting" && { waitingId: "sample" }),
            }
      }
      find={async () => (answer === "found" ? { status: "found", id: "sample" } : signedOut)}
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
