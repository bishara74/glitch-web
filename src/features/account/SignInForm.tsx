"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/ui/Button";
import { Field } from "@/ui/Field";

import type { AppErrorCode } from "@/lib/result";
import { requestWhatsAppCode, signInWithGoogle, verifyWhatsAppCode } from "./actions";
import type { SignInCopy } from "./signInCopy";
import { useResendCountdown } from "./useResendCountdown";

type Work = "send" | "verify" | "resend" | "google";

/** The callback returns to the exact page, without carrying a previous failed sign-in notice. */
function returnPath(): string {
  const url = new URL(window.location.href);
  if (url.searchParams.get("sign_in") === "failed") url.searchParams.delete("sign_in");
  return url.pathname + url.search + url.hash;
}

export function SignInForm({
  open,
  copy,
  failed,
  onSuccess,
  onEmbedded,
}: {
  open: boolean;
  copy: SignInCopy;
  failed: boolean;
  onSuccess: () => void;
  onEmbedded: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [sentPhone, setSentPhone] = useState("");
  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<AppErrorCode | null>(failed ? "sign_in_unavailable" : null);
  const [work, setWork] = useState<Work | null>(null);
  const [, startTransition] = useTransition();
  const locked = useRef(false);
  const isOpen = useRef(open);
  const hadCode = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const countdown = useResendCountdown();

  useEffect(() => {
    isOpen.current = open;
    return () => {
      isOpen.current = false;
    };
  }, [open]);
  useEffect(() => {
    if (sentPhone || hadCode.current) input.current?.focus();
    hadCode.current = Boolean(sentPhone);
  }, [sentPhone]);

  function report(errorCode: AppErrorCode) {
    if (errorCode === "sign_in_embedded") return onEmbedded();
    setError(errorCode);
    if (errorCode === "phone_invalid" || errorCode === "code_invalid") input.current?.focus();
  }

  function run(kind: Work, action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setWork(kind);
    setError(null);
    if (kind === "resend") setResent(false);
    startTransition(async () => {
      try {
        await action();
      } catch {
        report("sign_in_unavailable");
      } finally {
        locked.current = false;
        setWork(null);
      }
    });
  }

  function send(resend = false) {
    run(resend ? "resend" : "send", async () => {
      const result = await requestWhatsAppCode(resend ? sentPhone : phone);
      if (!result.ok) {
        if (resend && result.error.code === "code_provider_limited") countdown.start();
        return report(result.error.code);
      }
      setSentPhone(result.data.phone);
      setCode("");
      setResent(resend);
      countdown.start();
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sentPhone) return send();
    run("verify", async () => {
      const result = await verifyWhatsAppCode(sentPhone, code);
      if (!result.ok) return report(result.error.code);
      onSuccess();
      router.refresh();
    });
  }

  function google() {
    run("google", async () => {
      const result = await signInWithGoogle(returnPath());
      if (!result.ok) return report(result.error.code);
      if (isOpen.current) window.location.assign(result.data.url);
    });
  }

  const busy = work !== null;
  const phoneError = error === "phone_invalid" ? copy.phoneInvalid : undefined;
  const codeError = error === "code_invalid" ? copy.codeInvalid : undefined;
  const errorText: Partial<Record<AppErrorCode, string>> = {
    code_rate_limited: copy.rateLimited,
    code_verify_limited: copy.verifyLimited,
    code_provider_limited: copy.providerLimited,
    sign_in_unavailable: copy.failed,
  };
  const generalError = error ? errorText[error] : undefined;
  return (
    <div className="grid gap-4">
      <form onSubmit={submit} noValidate className="grid gap-3">
        {sentPhone ? (
          <>
            <p role="status" className="type-body text-ink-muted">
              {resent ? copy.codeResent : copy.codeSent} <bdi dir="ltr">{sentPhone}</bdi>
            </p>
            <Field
              ref={input}
              label={copy.code}
              value={code}
              readOnly={busy}
              leftToRight
              inputMode="numeric"
              autoComplete="one-time-code"
              error={codeError}
              onChange={(event) => {
                setCode(
                  event.target.value
                    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15))
                    .replace(/\D/g, "")
                    .slice(0, 6),
                );
                setError(null);
              }}
            />
            <Button
              type="submit"
              busy={work === "verify"}
              unavailable={busy && work !== "verify" ? copy.verify : undefined}
            >
              {copy.verify}
            </Button>
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                kind="quiet"
                busy={work === "resend"}
                unavailable={
                  countdown.seconds
                    ? copy.resendCountdown.replace("{seconds}", String(countdown.seconds))
                    : busy && work !== "resend"
                      ? copy.resend
                      : undefined
                }
                onClick={() => send(true)}
              >
                {copy.resend}
              </Button>
              <Button
                kind="quiet"
                unavailable={busy ? copy.changeNumber : undefined}
                onClick={() => {
                  setSentPhone("");
                  setCode("");
                  setError(null);
                }}
              >
                {copy.changeNumber}
              </Button>
            </div>
          </>
        ) : (
          <>
            <Field
              ref={input}
              label={copy.phone}
              hint={copy.phoneHint}
              value={phone}
              readOnly={busy}
              type="tel"
              autoComplete="tel"
              leftToRight
              maxLength={32}
              error={phoneError}
              onChange={(event) => {
                setPhone(event.target.value);
                setError(null);
              }}
            />
            <Button
              type="submit"
              busy={work === "send"}
              unavailable={busy && work !== "send" ? copy.whatsapp : undefined}
            >
              {copy.whatsapp}
            </Button>
            <Button
              kind="secondary"
              busy={work === "google"}
              unavailable={busy && work !== "google" ? copy.google : undefined}
              onClick={google}
            >
              {copy.google}
            </Button>
          </>
        )}
        <p role="status" className="type-helper text-ink-muted empty:hidden">
          {work === "google"
            ? copy.returning
            : work === "verify"
              ? copy.verifying
              : work
                ? copy.sending
                : ""}
        </p>
        {generalError && (
          <p role="alert" className="type-error text-ink">
            {generalError}
          </p>
        )}
      </form>
      <p className="type-helper text-ink-muted">{copy.firstTime}</p>
    </div>
  );
}
