"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { SignInSheet, type View } from "@/features/account/SignInSheet";
import type { SignInCopy } from "@/features/account/signInCopy";

export interface SignInWays {
  copy: SignInCopy;
  whatsappEnabled: boolean;
  captchaSiteKey: string;
}

/* Where focus goes after a sign-in by code: the button that opened the sheet is gone by then. */
export const notYouId = "details-not-you";
export const confirmId = "details-confirm";

export type ShowSignIn = (view: View, opener: RefObject<HTMLButtonElement | null>) => void;

/**
 * The details screen's sign-in sheet. It has forms of its own, so it must be rendered outside the
 * details form: a portal would not do, as React passes the submit event up its own tree.
 */
export function useSignInSheet(
  { copy, whatsappEnabled, captchaSiteKey }: SignInWays,
  isSignedIn: boolean,
) {
  const [sheet, setSheet] = useState<{
    open: boolean;
    view: View;
    visit: number;
    /** Focus goes back here. */
    opener: RefObject<HTMLButtonElement | null>;
  } | null>(null);
  const show: ShowSignIn = (view, opener) =>
    setSheet((before) => ({ open: true, view, opener, visit: (before?.visit ?? 0) + 1 }));
  const close = () => setSheet((before) => before && { ...before, open: false });

  const signedInHere = useRef(false);
  useEffect(() => {
    if (!isSignedIn || !signedInHere.current) return;
    signedInHere.current = false;
    (document.getElementById(notYouId) ?? document.getElementById(confirmId))?.focus();
  }, [isSignedIn]);

  const element = sheet && (
    <SignInSheet
      key={sheet.view}
      open={sheet.open}
      start={sheet.view}
      visit={sheet.visit}
      failed={false}
      copy={copy}
      whatsappEnabled={whatsappEnabled}
      captchaSiteKey={captchaSiteKey}
      returnTo={sheet.opener}
      onClose={close}
      onSuccess={() => {
        signedInHere.current = true;
        close();
      }}
    />
  );
  return { show, element };
}
