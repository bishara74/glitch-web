"use client";

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import { AccountIcon } from "@/ui/icons";
import { FailedSignIn } from "./FailedSignIn";
import { isEmbeddedBrowser } from "./inAppBrowser";
import { SignInSheet } from "./SignInSheet";
import type { SignInCopy } from "./signInCopy";

const noSubscription = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export function SignInLauncher({
  account,
  label,
  copy,
  className,
  signedIn,
}: {
  account: string;
  label: string;
  copy: SignInCopy;
  className: string;
  signedIn: boolean;
}) {
  const [sheet, setSheet] = useState<{ open: boolean; embedded: boolean; failed: boolean } | null>(
    null,
  );
  const [completed, setCompleted] = useState(false);
  const accountLink = useRef<HTMLAnchorElement>(null);
  // The server-rendered button cannot open a dialog until React has attached its click handler.
  const ready = useSyncExternalStore(noSubscription, clientReady, serverReady);
  const show = useCallback((failed: boolean) => {
    setSheet((previous) => ({
      open: true,
      embedded: previous?.embedded === true || isEmbeddedBrowser(),
      failed,
    }));
  }, []);
  const failed = useCallback(() => show(true), [show]);
  function close() {
    setSheet((previous) => previous && { ...previous, open: false });
  }
  function complete() {
    close();
    setCompleted(true);
  }
  useEffect(() => {
    if (!signedIn || !completed) return;
    // Wait for the closed dialog to give focus back before focusing its new replacement.
    const frame = requestAnimationFrame(() => accountLink.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [signedIn, completed]);
  return (
    <>
      <span role="status" className="sr-only">
        {signedIn && completed ? copy.signedIn : ""}
      </span>
      {signedIn ? (
        <Link ref={accountLink} href="/account" className={className}>
          <AccountIcon className="lg:hidden" />
          <span className="sr-only lg:not-sr-only">{account}</span>
        </Link>
      ) : (
        <>
          <button
            type="button"
            disabled={!ready}
            className={`${className} press cursor-pointer`}
            aria-haspopup="dialog"
            aria-expanded={sheet?.open ?? false}
            onClick={() => show(false)}
          >
            <AccountIcon className="lg:hidden" />
            <span className="sr-only lg:hidden">{account}</span>
            <span className="max-lg:hidden">{label}</span>
          </button>
          {sheet && (
            <SignInSheet
              {...sheet}
              copy={copy}
              onClose={close}
              onSuccess={complete}
              onEmbedded={() => setSheet((previous) => previous && { ...previous, embedded: true })}
            />
          )}
          <Suspense>
            <FailedSignIn onFailed={failed} />
          </Suspense>
        </>
      )}
    </>
  );
}
