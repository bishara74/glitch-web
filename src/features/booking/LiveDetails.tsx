"use client";

import { useLocale } from "next-intl";
import { signOut } from "@/features/account/actions";
import { getPathname, useRouter } from "@/i18n/navigation";
import { bookWithDetails, closeDetails, openDetails } from "./actions";
import { findByFetch, reachSite } from "./connection";
import type { DetailsFormProps } from "./DetailsForm";
import { DetailsScreen } from "./DetailsScreen";

const actions = {
  open: openDetails,
  close: closeDetails,
  book: bookWithDetails,
  find: findByFetch,
  reach: reachSite,
};

type LiveDetailsProps = Omit<DetailsFormProps, "actions" | "onSent" | "onBack"> & {
  /** The booking page's query, for the way back. */
  query: string;
};

export function LiveDetails({ query, ...props }: LiveDetailsProps) {
  const router = useRouter();
  const locale = useLocale();
  return (
    <DetailsScreen
      {...props}
      actions={{
        ...actions,
        refresh: () => router.refresh(),
        signOut: async () => {
          const answer = await signOut();
          // The page and its header are read again, as for somebody signed out.
          if (answer.ok) router.refresh();
          return answer;
        },
      }}
      onSent={(id, isEarlier, byLoad) => {
        const href = `/book/done/${id}${isEarlier ? "?earlier=1" : ""}`;
        if (byLoad) window.location.assign(getPathname({ href, locale }));
        else router.push(href);
      }}
      onBack={() => router.replace(`/book?${query}`)}
    />
  );
}
