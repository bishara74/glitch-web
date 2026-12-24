"use client";

import { Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { AccountIcon } from "@/ui/icons";
import { SignInSheet, isEmbeddedBrowser } from "./SignInSheet";
import type { SignInCopy } from "./signInCopy";

const noSubscription = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

function FailedSignIn({ onFailed }: { onFailed: () => void }) {
  const failed = useSearchParams().get("sign_in") === "failed";
  useEffect(() => {
    if (failed) onFailed();
  }, [failed, onFailed]);
  return null;
}

export function SignInLauncher({
  account,
  label,
  copy,
  className,
}: {
  account: string;
  label: string;
  copy: SignInCopy;
  className: string;
}) {
  const [sheet, setSheet] = useState({ open: false, embedded: false, failed: false, attempt: 0 });
  // The server-rendered button cannot open a dialog until React has attached its click handler.
  const ready = useSyncExternalStore(noSubscription, clientReady, serverReady);
  const show = useCallback((failed: boolean) => {
    setSheet((previous) => ({
      open: true,
      embedded: isEmbeddedBrowser(),
      failed,
      attempt: previous.attempt + 1,
    }));
  }, []);
  const failed = useCallback(() => show(true), [show]);
  return (
    <>
      <button
        type="button"
        disabled={!ready}
        className={`${className} press cursor-pointer`}
        aria-haspopup="dialog"
        aria-expanded={sheet.open}
        onClick={() => show(false)}
      >
        <AccountIcon className="lg:hidden" />
        <span className="sr-only lg:hidden">{account}</span>
        <span className="max-lg:hidden">{label}</span>
      </button>
      <SignInSheet
        {...sheet}
        copy={copy}
        onClose={() => setSheet((previous) => ({ ...previous, open: false }))}
      />
      <Suspense>
        <FailedSignIn onFailed={failed} />
      </Suspense>
    </>
  );
}
