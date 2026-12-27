"use client";

import { useRef, useState } from "react";
import { signInWithGoogle } from "./actions";
import { isEmbeddedBrowser } from "./inAppBrowser";

/**
 * Goes to Google and back to this very page. Inside an app's own browser Google refuses, so
 * `onEmbedded` shows how to leave it instead.
 */
export function useGoogleSignIn(onEmbedded: () => void) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const canRedirect = useRef(false);

  async function start() {
    if (busy) return;
    setFailed(false);
    if (isEmbeddedBrowser()) return onEmbedded();
    setBusy(true);
    canRedirect.current = true;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("sign_in") === "failed") url.searchParams.delete("sign_in");
      const result = await signInWithGoogle(url.pathname + url.search + url.hash);
      if (!canRedirect.current) return;
      if (result.ok) window.location.assign(result.data.url);
      else if (result.error.code === "sign_in_embedded") onEmbedded();
      else setFailed(true);
    } catch {
      if (canRedirect.current) setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return {
    start,
    busy,
    failed,
    /** The customer closed what asked: don't send them to Google after all. */
    cancel() {
      canRedirect.current = false;
      setFailed(false);
    },
  };
}
