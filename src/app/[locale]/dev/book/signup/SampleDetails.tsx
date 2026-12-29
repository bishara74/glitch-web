"use client";

import type { FindRequestResult } from "@/features/booking/createBookingTypes";
import { useLocale } from "next-intl";
import { type DetailsActions, type DetailsFormProps } from "@/features/booking/DetailsForm";
import { DetailsScreen } from "@/features/booking/DetailsScreen";
import { getPathname, useRouter } from "@/i18n/navigation";
import type { SampleDetailsOptions } from "./sample";

type SampleDetailsProps = Omit<DetailsFormProps, "actions" | "onSent" | "onBack"> & {
  options: SampleDetailsOptions;
  /** The booking page's query, for the way back. */
  query: string;
};

const nothing = () => new Promise<never>(() => {});
const found: FindRequestResult = { status: "unavailable", signIn: true };

/** The details screen with no database: the address says what the server answers. */
export function SampleDetails({ options, query, ...props }: SampleDetailsProps) {
  const router = useRouter();
  const locale = useLocale();
  const { answer, hold } = options;
  const waiting = { waitingId: "sample" };
  const actions: DetailsActions = {
    open: async () =>
      hold
        ? { ok: false, reason: hold, stations: [], ...(hold === "request_waiting" && waiting) }
        : { ok: true, expiresAt: "2026-11-19T20:00:00Z" },
    close: async () => {},
    ...(options.reach === "0" && { reach: async () => false }),
    // An earlier request of this tab, sent signed in.
    find: async () => found,
    book: async () => {
      if (answer === "slow") return nothing();
      if (answer === "sent") return { ok: true, id: "sample" };
      if (answer === "invalid_details") {
        return { ok: false, reason: answer, fields: ["phone", "username"], stations: [] };
      }
      return {
        ok: false,
        reason: answer,
        stations: options.named,
        ...(answer === "request_waiting" && waiting),
      };
    },
    signOut: async () => {
      router.replace(`/dev/book/signup?${query}`);
      return { ok: true };
    },
  };
  return (
    <DetailsScreen
      {...props}
      actions={actions}
      onSent={(_id, _isEarlier, byLoad) => {
        const href = "/dev/book/done?state=waiting";
        if (byLoad) window.location.assign(getPathname({ href, locale }));
        else router.push(href);
      }}
      onBack={() => router.replace(`/dev/book?${query}`)}
    />
  );
}
