"use client";

import { useTranslations } from "next-intl";
import { openSignIn } from "@/features/account/openSignIn";
import { Button, ButtonLink } from "@/ui/Button";
import type { Refused } from "./useBookingRequest";

interface RefusalOfferProps {
  refused: Refused | null;
  /** False when somebody is signed in already. */
  canSignIn?: boolean;
  /** Where signing in is on this page; without it the header's sheet opens. */
  onSignIn?: () => void;
  /** Leaving has something to close first; without it this is a plain link. */
  onOpen?: (id: string) => void;
}

/** What a refusal's sentence offers to do about it. */
export function RefusalOffer({ refused, canSignIn = true, onSignIn, onOpen }: RefusalOfferProps) {
  const t = useTranslations("details.signup");
  if (!refused) return null;
  const waitingId = "waitingId" in refused ? refused.waitingId : undefined;
  if (waitingId) {
    return onOpen ? (
      <Button kind="quiet" onClick={() => onOpen(waitingId)}>
        {t("openWaiting")}
      </Button>
    ) : (
      <ButtonLink kind="quiet" href={`/book/done/${waitingId}`}>
        {t("openWaiting")}
      </ButtonLink>
    );
  }
  /* A request sent signed in, which only that can find; or too many without an account here,
     which only the details screen is told. */
  const needsSignIn =
    ("signIn" in refused && refused.signIn) || (refused.reason === "address_full" && onSignIn);
  if (!needsSignIn || !canSignIn) return null;
  return (
    <Button
      kind="quiet"
      onClick={(event) => (onSignIn ? onSignIn() : openSignIn(event.currentTarget))}
    >
      {t("signInTitle")}
    </Button>
  );
}
