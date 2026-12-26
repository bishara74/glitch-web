"use client";

import Script from "next/script";
import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";

type Turnstile = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      action: "account-otp";
      appearance: "interaction-only";
      theme: "dark";
      size: "compact" | "normal";
      language: string;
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
  const locale = useLocale();
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const api = turnstile();
    if (!ready || !api || !host.current) return;
    let id: string;
    let active = true;
    try {
      id = api.render(host.current, {
        sitekey: siteKey,
        action: "account-otp",
        appearance: "interaction-only",
        theme: "dark",
        size: window.matchMedia("(max-width: 331px)").matches ? "compact" : "normal",
        language: locale,
        callback: (token) => {
          if (active) onToken(token);
        },
        "expired-callback": () => {
          if (active) onToken("");
        },
        "error-callback": () => {
          if (active) onError();
          return true;
        },
      });
    } catch {
      onError();
      return;
    }
    return () => {
      active = false;
      api.remove(id);
    };
  }, [ready, siteKey, locale, onToken, onError]);

  function scriptReady() {
    if (turnstile()) setReady(true);
  }

  return (
    <div ref={host} className="empty:hidden">
      <Script
        id="glitch-turnstile"
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onLoad={() => {
          if (turnstile()) scriptReady();
          else onError();
        }}
        onReady={scriptReady}
        onError={onError}
      />
    </div>
  );
}
