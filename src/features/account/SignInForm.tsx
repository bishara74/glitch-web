"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/ui/Button";
import { Field } from "@/ui/Field";

import type { AppErrorCode } from "@/lib/result";
import { requestWhatsAppCode, signInWithGoogle, verifyWhatsAppCode } from "./actions";
import type { SignInCopy } from "./signInCopy";

type Work = "send" | "verify" | "resend" | "google";

/** The callback returns to the exact page, without carrying a previous failed sign-in notice. */
function returnPath(): string {
  const url = new URL(window.location.href);
  if (url.searchParams.get("sign_in") === "failed") url.searchParams.delete("sign_in");
  return url.pathname + url.search + url.hash;
}

export function SignInForm({
  copy,
  failed,
  onSuccess,
}: {
  copy: SignInCopy;
  failed: boolean;
  onSuccess: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [sentPhone, setSentPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<AppErrorCode | null>(failed ? "sign_in_unavailable" : null);
  const [work, setWork] = useState<Work | null>(null);
  const [, startTransition] = useTransition();
  const locked = useRef(false);
  const active = useRef(true);
  const hadCode = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (sentPhone || hadCode.current) input.current?.focus();
    hadCode.current = Boolean(sentPhone);
  }, [sentPhone]);

  function report(errorCode: AppErrorCode) {
    setError(errorCode);
    if (errorCode === "phone_invalid" || errorCode === "code_invalid") input.current?.focus();
  }

  function run(kind: Work, action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setWork(kind);
    setError(null);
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
      if (!result.ok) return report(result.error.code);
      setSentPhone(result.data.phone);
      setCode("");
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sentPhone) return send();
    run("verify", async () => {
      const result = await verifyWhatsAppCode(sentPhone, code);
      if (!result.ok) return report(result.error.code);
      if (active.current) onSuccess();
      router.refresh();
    });
  }

  function google() {
    run("google", async () => {
      const result = await signInWithGoogle(returnPath());
      if (!result.ok) return report(result.error.code);
      if (active.current) window.location.assign(result.data.url);
    });
  }

  const busy = work !== null;
  const phoneError = error === "phone_invalid" ? copy.phoneInvalid : undefined;
  const codeError = error === "code_invalid" ? copy.codeInvalid : undefined;
  const generalError =
    error === "code_rate_limited"
      ? copy.rateLimited
      : error && !phoneError && !codeError
        ? copy.failed
        : null;
  return (
    <div className="grid gap-4">
      <form onSubmit={submit} noValidate className="grid gap-3">
        {sentPhone ? (
          <>
            <p role="status" className="type-body text-ink-muted">
              {copy.codeSent} <bdi dir="ltr">{sentPhone}</bdi>
            </p>
            <Field
              ref={input}
              label={copy.code}
              value={code}
              readOnly={busy}
              leftToRight
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              error={codeError}
              onChange={(event) => {
                setCode(event.target.value);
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
                unavailable={busy && work !== "resend" ? copy.resend : undefined}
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
