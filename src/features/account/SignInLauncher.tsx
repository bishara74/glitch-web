"use client";

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import { AccountIcon } from "@/ui/icons";
import { FailedSignIn } from "./FailedSignIn";
import { openSignInEvent } from "./openSignIn";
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
  whatsappEnabled,
  captchaSiteKey,
}: {
  account: string;
  label: string;
  copy: SignInCopy;
  className: string;
  signedIn: boolean;
  whatsappEnabled: boolean;
  captchaSiteKey: string;
}) {
  const [sheet, setSheet] = useState<{ open: boolean; failed: boolean; visit: number } | null>(
    null,
  );
  const [completed, setCompleted] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  /* Where the focus goes back to: the button here, or whoever asked for the sheet. */
  const returnTo = useRef<HTMLElement>(null);
  const [fromHeader, setFromHeader] = useState(false);
  const restoreAccountFocus = useRef(false);
  const accountLink = useRef<HTMLAnchorElement>(null);
  // The server-rendered button cannot open a dialog until React has attached its click handler.
  const ready = useSyncExternalStore(noSubscription, clientReady, serverReady);
  const show = useCallback((failed: boolean) => {
    setSheet((previous) => ({ open: true, failed, visit: (previous?.visit ?? 0) + 1 }));
  }, []);
  const failed = useCallback(() => show(true), [show]);
  useEffect(() => {
    if (signedIn) return;
    function asked(event: Event) {
      returnTo.current = (event as CustomEvent<HTMLElement>).detail;
      setFromHeader(false);
      show(false);
    }
    document.addEventListener(openSignInEvent, asked);
    return () => document.removeEventListener(openSignInEvent, asked);
  }, [signedIn, show]);
  function close() {
    setSheet((previous) => previous && { ...previous, open: false });
  }
  function complete() {
    const active = document.activeElement;
    restoreAccountFocus.current =
      active === opener.current || Boolean(active?.closest("dialog[open]"));
    close();
    setCompleted(true);
  }
  useEffect(() => {
    if (!completed) return;
    if (signedIn) {
      if (restoreAccountFocus.current && document.activeElement === document.body) {
        accountLink.current?.focus();
      }
      return;
    }
    function moved(event: Event) {
      if (
        event.target !== opener.current &&
        !(event.target instanceof Element && event.target.closest("dialog[open]"))
      ) {
        restoreAccountFocus.current = false;
      }
    }
    document.addEventListener("focusin", moved);
    document.addEventListener("pointerdown", moved);
    return () => {
      document.removeEventListener("focusin", moved);
      document.removeEventListener("pointerdown", moved);
    };
  }, [signedIn, completed]);
  return (
    <>
      <span role="status" className="sr-only">
        {signedIn && completed ? copy.signedIn : ""}
      </span>
      {signedIn ? (
        <Link ref={accountLink} href="/account/bookings" className={className}>
          <AccountIcon className="lg:hidden" />
          <span className="sr-only lg:not-sr-only">{account}</span>
        </Link>
      ) : (
        <>
          <button
            ref={opener}
            type="button"
            disabled={!ready}
            className={`${className} press cursor-pointer`}
            aria-haspopup="dialog"
            aria-expanded={sheet?.open ?? false}
            onClick={() => {
              returnTo.current = null;
              setFromHeader(true);
              show(false);
            }}
          >
            <AccountIcon className="lg:hidden" />
            <span className="sr-only lg:hidden">{account}</span>
            <span className="max-lg:hidden">{label}</span>
          </button>
          {sheet && (
            <SignInSheet
              {...sheet}
              copy={copy}
              // The way back for a guest. Not where someone asked for the sheet from a page.
              offersBookings={fromHeader}
              onClose={close}
              returnTo={opener}
              onSuccess={complete}
              whatsappEnabled={whatsappEnabled}
              captchaSiteKey={captchaSiteKey}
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
