"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/ui/Button";
import { Sheet } from "@/ui/Sheet";
import { signInWithGoogle } from "./actions";
import { BrowserSteps } from "./BrowserSteps";
import { isEmbeddedBrowser } from "./inAppBrowser";
import { SignInForm } from "./SignInForm";
import type { SignInCopy } from "./signInCopy";

type View = "methods" | "email" | "whatsapp" | "browser";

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
}) {
  const [view, setView] = useState<View>("methods");
  const [busy, setBusy] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const [dismissedFailure, setDismissedFailure] = useState(false);
  const canRedirect = useRef(false);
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

  async function google() {
    if (busy) return;
    setGoogleFailed(false);
    setDismissedFailure(true);
    if (isEmbeddedBrowser()) {
      setView("browser");
      return;
    }
    setBusy(true);
    canRedirect.current = true;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("sign_in") === "failed") url.searchParams.delete("sign_in");
      const result = await signInWithGoogle(url.pathname + url.search + url.hash);
      if (!canRedirect.current) return;
      if (result.ok) window.location.assign(result.data.url);
      else if (result.error.code === "sign_in_embedded") setView("browser");
      else setGoogleFailed(true);
    } catch {
      if (canRedirect.current) setGoogleFailed(true);
    } finally {
      setBusy(false);
    }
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
        canRedirect.current = false;
        setGoogleFailed(false);
        onClose();
      }}
      title={titles[currentView]}
      closeLabel={copy.close}
    >
      {currentView === "methods" ? (
        <div className="grid gap-3">
          <Button ref={methodButton} busy={busy} onClick={google}>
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
          {(googleFailed || (failed && !dismissedFailure)) && (
            <p role="alert" className="type-error text-ink">
              {copy.failed}
            </p>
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
