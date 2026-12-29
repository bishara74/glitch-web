"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Button, ButtonLink } from "@/ui/Button";
import { Sheet } from "@/ui/Sheet";
import { BrowserSteps } from "./BrowserSteps";
import { SignInForm } from "./SignInForm";
import type { SignInCopy } from "./signInCopy";
import { useGoogleSignIn } from "./useGoogleSignIn";

export type View = "methods" | "email" | "whatsapp" | "browser";

export function SignInSheet({
  open,
  failed,
  whatsappEnabled,
  captchaSiteKey,
  visit,
  returnTo,
  onClose,
  onSuccess,
  copy,
  start = "methods",
  offersBookings = false,
}: {
  open: boolean;
  failed: boolean;
  whatsappEnabled: boolean;
  captchaSiteKey: string;
  visit: number;
  returnTo: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSuccess: () => void;
  copy: SignInCopy;
  /** Where the sheet opens: the choice of ways, or one of them. */
  start?: View;
  /** A link to the bookings made in this browser without an account. */
  offersBookings?: boolean;
}) {
  const [view, setView] = useState<View>(start);
  const google = useGoogleSignIn(() => setView("browser"));
  const { busy } = google;
  const [dismissedFailure, setDismissedFailure] = useState(false);
  const methodButton = useRef<HTMLButtonElement>(null);
  const browserBack = useRef<HTMLButtonElement>(null);
  const returningToMethods = useRef(false);
  const currentView = view === "whatsapp" && !whatsappEnabled ? "methods" : view;

  useEffect(() => {
    if (currentView === "browser") browserBack.current?.focus();
    if (currentView !== "methods" || !returningToMethods.current) return;
    returningToMethods.current = false;
    methodButton.current?.focus();
  }, [currentView]);

  function back() {
    returningToMethods.current = true;
    setView("methods");
  }

  function startGoogle() {
    setDismissedFailure(true);
    void google.start();
  }

  const titles = {
    methods: copy.welcome,
    email: copy.emailCode,
    whatsapp: copy.whatsapp,
    browser: copy.browserTitle,
  };

  return (
    <Sheet
      open={open}
      centerOnDesktop
      returnTo={returnTo}
      onClose={() => {
        google.cancel();
        onClose();
      }}
      title={titles[currentView]}
      closeLabel={copy.close}
    >
      {currentView === "methods" ? (
        <div className="grid gap-3">
          <Button ref={methodButton} busy={busy} onClick={startGoogle}>
            {copy.google}
          </Button>
          <Button
            kind="secondary"
            unavailable={busy ? copy.emailCode : undefined}
            onClick={() => setView("email")}
          >
            {copy.emailCode}
          </Button>
          {whatsappEnabled && (
            <Button
              kind="quiet"
              className="justify-self-center"
              unavailable={busy ? copy.whatsapp : undefined}
              onClick={() => setView("whatsapp")}
            >
              {copy.whatsapp}
            </Button>
          )}
          <p role="status" className="type-helper text-ink-muted empty:hidden">
            {busy ? copy.returning : ""}
          </p>
          {(google.failed || (failed && !dismissedFailure)) && (
            <p role="alert" className="type-error text-ink">
              {copy.failed}
            </p>
          )}
          {offersBookings && (
            <ButtonLink
              kind="quiet"
              href="/account/bookings"
              className="justify-self-center"
              onClick={onClose}
            >
              {copy.myBookings}
            </ButtonLink>
          )}
        </div>
      ) : currentView === "browser" ? (
        <div className="grid gap-3">
          <BrowserSteps copy={copy} />
          <Button ref={browserBack} kind="quiet" className="justify-self-start" onClick={back}>
            {copy.back}
          </Button>
        </div>
      ) : null}
      {(["email", "whatsapp"] as const).map((method) => {
        if (method === "whatsapp" && !whatsappEnabled) return null;
        const selected = currentView === method;
        return (
          <div key={method} hidden={!selected}>
            <SignInForm
              open={open && selected}
              sheetOpen={open}
              visit={visit}
              captchaSiteKey={captchaSiteKey}
              method={method}
              copy={copy}
              onSuccess={onSuccess}
              onBack={back}
            />
          </div>
        );
      })}
    </Sheet>
  );
}
