"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type Turnstile = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      action: "account-otp";
      appearance: "interaction-only";
      theme: "dark";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => boolean;
    },
  ) => string;
  remove: (id: string) => void;
};

function turnstile() {
  return (window as Window & { turnstile?: Turnstile }).turnstile;
}

/** A fresh single-use challenge for each send, including resends. */
export function CodeCaptcha({
  siteKey,
  onToken,
  onError,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  onError: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const api = turnstile();
    if (!ready || !api || !host.current) return;
    let id: string;
    try {
      id = api.render(host.current, {
        sitekey: siteKey,
        action: "account-otp",
        appearance: "interaction-only",
        theme: "dark",
        callback: onToken,
        "expired-callback": () => onToken(""),
        "error-callback": () => {
          onError();
          return true;
        },
      });
    } catch {
      onError();
      return;
    }
    return () => api.remove(id);
  }, [ready, siteKey, onToken, onError]);

  return (
    <div ref={host} className="empty:hidden">
      <Script
        id="glitch-turnstile"
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={() => setReady(true)}
        onError={onError}
      />
    </div>
  );
}
