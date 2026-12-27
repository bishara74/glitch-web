"use client";

import { useTranslations } from "next-intl";
import { Suspense, useCallback, useRef, useState } from "react";
import { FailedSignIn } from "@/features/account/FailedSignIn";
import { SignInSheet, type View } from "@/features/account/SignInSheet";
import type { SignInCopy } from "@/features/account/signInCopy";
import { useGoogleSignIn } from "@/features/account/useGoogleSignIn";
import { Button } from "@/ui/Button";
import type { DetailsStart } from "./detailsTypes";

export interface SignInWays {
  copy: SignInCopy;
  whatsappEnabled: boolean;
  captchaSiteKey: string;
}

interface SignInBlockProps extends SignInWays {
  signedIn: DetailsStart["signedIn"];
  /** Signs out; without it there is no "Not you?". */
  onNotYou?: () => Promise<void> | void;
}

/** Where "Sign in" above Confirm takes the reader. */
export const firstWayId = "details-google";

const choice =
  "press edge min-h-12 cursor-pointer px-2 py-2 text-center text-ink inset-ring inset-ring-line hover:bg-line-quiet";

/** Signing in is offered and never asked for. Signed in, it is one row. */
export function SignInBlock(props: SignInBlockProps) {
  const { signedIn, copy, whatsappEnabled, captchaSiteKey } = props;
  const t = useTranslations("details.signup");
  const [sheet, setSheet] = useState<{ open: boolean; view: View; visit: number } | null>(null);
  const [cameBackFailed, setCameBackFailed] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const emailButton = useRef<HTMLButtonElement>(null);
  const show = (view: View) =>
    setSheet((before) => ({ open: true, view, visit: (before?.visit ?? 0) + 1 }));
  const close = () => setSheet((before) => before && { ...before, open: false });
  const google = useGoogleSignIn(() => show("browser"));
  const failed = useCallback(() => setCameBackFailed(true), []);
  const [isLeaving, setLeaving] = useState(false);
  async function notYou() {
    if (isLeaving) return;
    setLeaving(true);
    await props.onNotYou?.();
    setLeaving(false);
  }

  if (signedIn) {
    return (
      <div className="flex min-h-12 flex-wrap items-center gap-x-2">
        <bdi dir="ltr" className="type-text-strong min-w-0 wrap-anywhere">
          {signedIn.label}
        </bdi>
        {props.onNotYou && (
          <>
            <span aria-hidden="true" className="type-text text-ink-muted">
              ·
            </span>
            <Button kind="quiet" busy={isLeaving} onClick={() => void notYou()}>
              {t("notYou")}
            </Button>
          </>
        )}
      </div>
    );
  }

  return (
    <section aria-labelledby="sign-in-title" className="grid gap-2.5">
      <div>
        <h2 id="sign-in-title" className="type-text-strong">
          {t("signInTitle")} <span className="font-normal text-ink-muted">{t("optional")}</span>
        </h2>
        <p className="type-note text-ink-muted">
          {t(whatsappEnabled ? "signInLeadWhatsapp" : "signInLeadEmail")}
        </p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(8rem,100%),1fr))] gap-2">
        <button
          id={firstWayId}
          ref={opener}
          type="button"
          aria-busy={google.busy || undefined}
          className={`type-provider ${choice} ${google.busy ? "working" : ""}`}
          onClick={() => {
            setCameBackFailed(false);
            void google.start();
          }}
        >
          Google
        </button>
        <button
          ref={emailButton}
          type="button"
          aria-haspopup="dialog"
          className={`type-option ${choice}`}
          onClick={() => show("email")}
        >
          {t("emailCode")}
        </button>
        {whatsappEnabled && (
          <button
            type="button"
            aria-haspopup="dialog"
            className={`type-option col-span-full ${choice}`}
            onClick={() => show("whatsapp")}
          >
            {t("waCode")}
          </button>
        )}
      </div>
      <p role="status" className="type-helper text-ink-muted empty:hidden">
        {google.busy ? copy.returning : ""}
      </p>
      {(google.failed || cameBackFailed) && (
        <p role="alert" className="type-error text-ink">
          {copy.failed}
        </p>
      )}
      <Suspense>
        <FailedSignIn onFailed={failed} />
      </Suspense>
      {sheet && (
        <SignInSheet
          key={sheet.view}
          open={sheet.open}
          start={sheet.view}
          visit={sheet.visit}
          failed={false}
          copy={copy}
          whatsappEnabled={whatsappEnabled}
          captchaSiteKey={captchaSiteKey}
          returnTo={sheet.view === "email" ? emailButton : opener}
          onClose={close}
          onSuccess={close}
        />
      )}
    </section>
  );
}
