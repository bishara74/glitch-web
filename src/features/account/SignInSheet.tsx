"use client";

import { Sheet } from "@/ui/Sheet";
import { SignInForm } from "./SignInForm";
import { BrowserSteps } from "./BrowserSteps";
import type { SignInCopy } from "./signInCopy";

export function SignInSheet({
  open,
  embedded,
  failed,
  onClose,
  onSuccess,
  onEmbedded,
  copy,
}: {
  open: boolean;
  embedded: boolean;
  failed: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onEmbedded: () => void;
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
        <BrowserSteps copy={copy} />
      ) : (
        <SignInForm
          open={open}
          copy={copy}
          failed={failed}
          onSuccess={onSuccess}
          onEmbedded={onEmbedded}
        />
      )}
    </Sheet>
  );
}
