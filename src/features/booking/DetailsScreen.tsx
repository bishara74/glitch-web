"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { Loading, Skeleton } from "@/ui/Skeleton";
import { DetailsForm, type DetailsFormProps } from "./DetailsForm";

const noSubscription = () => () => {};

export function DetailsLoading() {
  const t = useTranslations("details.signup");
  return (
    <div className="details-panel px-4 pt-14">
      <Loading label={t("loading")}>
        <div className="grid gap-5">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-13" />
          ))}
        </div>
      </Loading>
    </div>
  );
}

/** The form starts from what the tab remembers, so it is built in the browser only. */
export function DetailsScreen(props: DetailsFormProps) {
  const isReady = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  return isReady ? <DetailsForm {...props} /> : <DetailsLoading />;
}
