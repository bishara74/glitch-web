"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AppErrorCode } from "@/lib/result";
import { Button } from "@/ui/Button";
import { Field } from "@/ui/Field";
import {
  requestEmailCode,
  requestWhatsAppCode,
  verifyEmailCode,
  verifyWhatsAppCode,
} from "./actions";
import { CodeCaptcha } from "./CodeCaptcha";
import type { SignInCopy } from "./signInCopy";
import { useResendCountdown } from "./useResendCountdown";

type Work = "send" | "verify" | "resend";

export function SignInForm({
  method,
  open,
  visit,
  captchaSiteKey,
  copy,
  onSuccess,
  onBack,
}: {
  method: "email" | "whatsapp";
  open: boolean;
  visit: number;
  captchaSiteKey: string;
  copy: SignInCopy;
  onSuccess: () => void;
  onBack: () => void;
}) {
  const [recipient, setRecipient] = useState("");
  const [delivery, setDelivery] = useState<{ recipient: string; challenge: string } | null>(null);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<{ code: AppErrorCode; visit: number } | null>(null);
  const error = notice?.visit === visit ? notice.code : null;
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaCycle, setCaptchaCycle] = useState(0);
  const [captchaFailure, setCaptchaFailure] = useState<number>();
  const captchaFailed = captchaFailure === visit;
  const captchaError = useCallback(() => {
    setCaptchaToken("");
    setCaptchaFailure(visit);
  }, [visit]);
  const captchaReady = useCallback((token: string) => {
    setCaptchaToken(token);
    setCaptchaFailure(undefined);
  }, []);
  const [work, setWork] = useState<Work | null>(null);
  const locked = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const countdown = useResendCountdown();
  const phone = method === "whatsapp";
  const changeRecipient = phone ? copy.changeNumber : copy.changeEmail;

  useEffect(() => {
    if (open) input.current?.focus();
  }, [delivery, open]);

  function report(errorCode: AppErrorCode) {
    setNotice({ code: errorCode, visit });
    if (["phone_invalid", "email_invalid", "code_invalid"].includes(errorCode))
      input.current?.focus();
  }

  async function run(kind: Work, action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setWork(kind);
    setNotice(null);
    try {
      await action();
    } catch {
      report("sign_in_unavailable");
    } finally {
      locked.current = false;
      setWork(null);
    }
  }

  function send(resend = false) {
    void run(resend ? "resend" : "send", async () => {
      if (!captchaToken) return report("captcha_required");
      const token = captchaToken;
      setCaptchaToken("");
      setCaptchaCycle((cycle) => cycle + 1);
      const address = resend && delivery ? delivery.recipient : recipient;
      if (phone) {
        const result = await requestWhatsAppCode(address, token);
        if (!result.ok) return report(result.error.code);
        setDelivery({ recipient: result.data.phone, challenge: result.data.challenge });
      } else {
        const result = await requestEmailCode(address, token);
        if (!result.ok) return report(result.error.code);
        setDelivery({ recipient: result.data.email, challenge: result.data.challenge });
      }
      setCode("");
      countdown.start();
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!delivery) return send();
    void run("verify", async () => {
      const verify = phone ? verifyWhatsAppCode : verifyEmailCode;
      const result = await verify(delivery.recipient, code, delivery.challenge);
      if (!result.ok) return report(result.error.code);
      onSuccess();
      router.refresh();
    });
  }

  const busy = work !== null;
  const fieldError = phone
    ? error === "phone_invalid"
      ? copy.phoneInvalid
      : undefined
    : error === "email_invalid"
      ? copy.emailInvalid
      : undefined;
  const errorText: Partial<Record<AppErrorCode, string>> = {
    captcha_required: copy.captchaRequired,
    phone_already_verified: copy.phoneAlreadyVerified,
    code_rate_limited: copy.rateLimited,
    code_verify_limited: copy.verifyLimited,
    code_provider_limited: copy.verifyLimited,
    sign_in_unavailable: copy.failed,
  };
  const generalError = error ? errorText[error] : undefined;
  return (
    <form onSubmit={submit} noValidate className="grid gap-3">
      {delivery ? (
        <>
          <p role="status" className="type-body text-ink-muted">
            {phone ? copy.phoneCodeSent : copy.emailCodeSent}{" "}
            <bdi dir="ltr" className="wrap-anywhere">
              {delivery.recipient}
            </bdi>
          </p>
          <Field
            ref={input}
            label={copy.code}
            value={code}
            readOnly={busy}
            leftToRight
            inputMode="numeric"
            autoComplete="one-time-code"
            error={error === "code_invalid" ? copy.codeInvalid : undefined}
            onChange={(event) => {
              setCode(
                event.target.value
                  .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15))
                  .replace(/\D/g, "")
                  .slice(0, 6),
              );
              setNotice(null);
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
              unavailable={busy ? changeRecipient : undefined}
              onClick={() => {
                setDelivery(null);
                setCode("");
                setNotice(null);
              }}
            >
              {changeRecipient}
            </Button>
          </div>
        </>
      ) : (
        <>
          <Field
            ref={input}
            label={phone ? copy.phone : copy.email}
            hint={phone ? copy.phoneHint : undefined}
            value={recipient}
            readOnly={busy}
            type={phone ? "tel" : "email"}
            autoComplete={phone ? "tel" : "email"}
            leftToRight
            maxLength={phone ? 32 : 254}
            error={fieldError}
            onChange={(event) => {
              setRecipient(event.target.value);
              setNotice(null);
            }}
          />
          <Button type="submit" busy={work === "send"}>
            {copy.sendCode}
          </Button>
        </>
      )}
      {captchaSiteKey &&
        work !== "send" &&
        work !== "resend" &&
        (!delivery || !countdown.seconds) && (
          <CodeCaptcha
            key={captchaCycle}
            siteKey={captchaSiteKey}
            onToken={captchaReady}
            onError={captchaError}
          />
        )}
      {captchaFailed && !generalError && (
        <p role="alert" className="type-error text-ink">
          {copy.captchaRequired}
        </p>
      )}
      <p role="status" className="type-helper text-ink-muted empty:hidden">
        {work === "verify" ? copy.verifying : work ? copy.sending : ""}
      </p>
      {generalError && (
        <p role="alert" className="type-error text-ink">
          {generalError}
        </p>
      )}
      <Button
        kind="quiet"
        className="justify-self-start"
        unavailable={busy ? copy.back : undefined}
        onClick={onBack}
      >
        {copy.back}
      </Button>
    </form>
  );
}
