"use client";

import { Suspense, useCallback, useState, useSyncExternalStore, useTransition } from "react";
import { signInWithGoogle } from "@/features/account/actions";
import { BrowserSteps } from "@/features/account/BrowserSteps";
import { FailedSignIn } from "@/features/account/FailedSignIn";
import { isEmbeddedBrowser } from "@/features/account/inAppBrowser";
import type { BrowserCopy } from "@/features/account/signInCopy";
import { Button } from "@/ui/Button";
import { useOffline } from "@/ui/useOffline";

const noSubscription = () => () => {};
const serverEmbedded = () => false;

export function StaffSignIn({
  next,
  label,
  errorText,
  offlineText,
  browserCopy,
}: {
  next: string;
  label: string;
  errorText: string;
  offlineText: string;
  browserCopy: BrowserCopy;
}) {
  const [error, setError] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const embedded = useSyncExternalStore(noSubscription, isEmbeddedBrowser, serverEmbedded);
  const showError = useCallback(() => setError(true), []);
  const [pending, startTransition] = useTransition();
  const offline = useOffline();
  return (
    <div className="grid gap-2">
      <Suspense>
        <FailedSignIn staff onFailed={showError} />
      </Suspense>
      {embedded || blocked ? (
        <>
          <h2 className="type-title">{browserCopy.browserTitle}</h2>
          <BrowserSteps copy={browserCopy} />
        </>
      ) : (
        <Button
          busy={pending}
          unavailable={offline ? offlineText : undefined}
          onClick={() => {
            if (isEmbeddedBrowser()) return setBlocked(true);
            setError(false);
            startTransition(async () => {
              try {
                const result = await signInWithGoogle(next);
                if (result.ok) window.location.assign(result.data.url);
                else if (result.error.code === "sign_in_embedded") setBlocked(true);
                else setError(true);
              } catch {
                setError(true);
              }
            });
          }}
        >
          {label}
        </Button>
      )}
      <p aria-live="polite" className="type-note text-danger">
        {error && errorText}
      </p>
    </div>
  );
}
