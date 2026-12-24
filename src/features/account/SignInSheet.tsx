"use client";

import { Sheet } from "@/ui/Sheet";
import { SignInForm } from "./SignInForm";
import { inAppBrowser } from "./inAppBrowser";
import type { SignInCopy } from "./signInCopy";

export function SignInSheet({
  open,
  embedded,
  failed,
  attempt,
  onClose,
  copy,
}: {
  open: boolean;
  embedded: boolean;
  failed: boolean;
  attempt: number;
  onClose: () => void;
  copy: SignInCopy;
}) {
  return (
    <Sheet
      open={open}
      centerOnDesktop
      onClose={onClose}
      title={embedded ? copy.browserTitle : copy.welcome}
      closeLabel={copy.close}
    >
      {embedded ? (
        <ol className="type-body grid list-decimal gap-3 ps-5 text-ink">
          <li>{copy.browserMenu}</li>
          <li>{copy.browserChoose}</li>
          <li>{copy.browserCopy}</li>
        </ol>
      ) : open ? (
        <SignInForm key={attempt} copy={copy} failed={failed} onSuccess={onClose} />
      ) : null}
    </Sheet>
  );
}

/** Read it at the point of opening, leaving the customer's booking page usable in webviews. */
export function isEmbeddedBrowser(): boolean {
  return inAppBrowser(navigator.userAgent);
}
