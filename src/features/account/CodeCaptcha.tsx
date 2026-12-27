"use client";

import { useLocale } from "next-intl";
import { useEffect, useRef } from "react";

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

let scriptLoad: Promise<Turnstile> | undefined;
let scriptFailed = false;

function loadTurnstile(retry: boolean): Promise<Turnstile> {
  if (scriptLoad && !(retry && scriptFailed)) return scriptLoad;
  scriptFailed = false;
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.async = true;
  scriptLoad = new Promise<Turnstile>((resolve, reject) => {
    script.onload = () => {
      const api = turnstile();
      if (api) resolve(api);
      else reject(new Error("Turnstile API is missing"));
    };
    script.onerror = () => reject(new Error("Turnstile did not load"));
    document.head.append(script);
  }).catch((error: unknown) => {
    script.remove();
    scriptFailed = true;
    throw error;
  });
  return scriptLoad;
}

/** A fresh single-use challenge for each send, including resends. */
export function CodeCaptcha({
  siteKey,
  scriptAttempt,
  onToken,
  onError,
  onScriptError,
}: {
  siteKey: string;
  scriptAttempt: number;
  onToken: (token: string) => void;
  onError: () => void;
  onScriptError: () => void;
}) {
  const locale = useLocale();
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let widget: { api: Turnstile; id: string } | undefined;
    let active = true;
    void loadTurnstile(scriptAttempt > 0).then(
      (api) => {
        if (!active) return;
        try {
          const id = api.render(element, {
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
          widget = { api, id };
        } catch {
          onError();
        }
      },
      () => {
        if (active) onScriptError();
      },
    );
    return () => {
      active = false;
      if (widget) widget.api.remove(widget.id);
    };
  }, [scriptAttempt, siteKey, locale, onToken, onError, onScriptError]);

  return <div ref={host} className="empty:hidden" />;
}
