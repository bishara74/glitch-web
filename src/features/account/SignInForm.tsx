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
import { normalizeCodeEmail, normalizeCodePhone, westernDigits } from "./codeRecipient";
import type { SignInCopy } from "./signInCopy";
import { moment } from "./elapsed";
import { useCaptchaToken } from "./useCaptchaToken";
import { useCodeDetails } from "./useCodeDetails";
import { useResendCountdown, type CodeMethod } from "./useResendCountdown";

type Work = "send" | "verify" | "resend";
type NoticeCode = AppErrorCode | "captcha_failed" | "code_expired";

export function SignInForm({
  method,
  open,
  sheetOpen,
  visit,
  captchaSiteKey,
  copy,
  onSuccess,
  onBack,
}: {
  method: CodeMethod;
  open: boolean;
  sheetOpen: boolean;
  visit: number;
  captchaSiteKey: string;
  copy: SignInCopy;
  onSuccess: () => void;
  onBack: () => void;
}) {
  const details = useCodeDetails(sheetOpen, () => report("code_expired"));
  const { recipient, delivery, code } = details;
  const [notice, setNotice] = useState<{ code: NoticeCode; visit: number } | null>(null);
  const error = notice?.visit === visit ? notice.code : null;
  const [captchaCycle, setCaptchaCycle] = useState(0);
  const [scriptAttempt, setScriptAttempt] = useState(0);
  const scriptFailed = useRef(false);
  const { onToken, onError, waitForToken, consume } = useCaptchaToken(open);
  const captchaReady = useCallback(
    (token: string) => {
      onToken(token);
      if (token) setNotice((old) => (old?.code === "captcha_failed" ? null : old));
    },
    [onToken],
  );
  const scriptError = useCallback(() => {
    scriptFailed.current = true;
    onError();
  }, [onError]);
  const [work, setWork] = useState<Work | null>(null);
  const locked = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const countdown = useResendCountdown(method);
  const phone = method === "whatsapp";
  const normalize = phone ? normalizeCodePhone : normalizeCodeEmail;
  const seconds = countdown.seconds(delivery?.recipient ?? normalize(recipient));
  const resendLabel = seconds
    ? copy.resendCountdown.replace("{seconds}", String(seconds))
    : undefined;
  const changeRecipient = phone ? copy.changeNumber : copy.changeEmail;

  useEffect(() => {
    if (open) input.current?.focus();
  }, [delivery, open]);

  function report(errorCode: NoticeCode) {
    // An answer from an earlier opening never replaces what this one says.
    setNotice((old) => (old && old.visit > visit ? old : { code: errorCode, visit }));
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
    const address = resend && delivery ? delivery.recipient : recipient;
    if (details.isOver()) return details.expire();
    if (countdown.seconds(normalize(address), moment())) return;
    void run(resend ? "resend" : "send", async () => {
      if (scriptFailed.current) {
        scriptFailed.current = false;
        consume();
        setScriptAttempt((attempt) => attempt + 1);
      }
      const token = captchaSiteKey ? await waitForToken() : null;
      if (token === undefined) return;
      if (details.isOver()) return details.expire();
      if (!token) return report("captcha_failed");
      const result = await (
        phone ? requestWhatsAppCode(address, token) : requestEmailCode(address, token)
      ).finally(() => {
        consume();
        setCaptchaCycle((cycle) => cycle + 1);
      });
      if (!result.ok) return report(result.error.code);
      const sentTo = "phone" in result.data ? result.data.phone : result.data.email;
      details.delivered(recipient || address, {
        recipient: sentTo,
        challenge: result.data.challenge,
      });
      countdown.start(sentTo);
      // The old code may have run out while this one was on its way.
      setNotice(null);
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (details.isOver()) return details.expire();
    if (!delivery) return send();
    void run("verify", async () => {
      const verify = phone ? verifyWhatsAppCode : verifyEmailCode;
      const result = await verify(delivery.recipient, code, delivery.challenge);
      if (!result.ok && result.error.code === "code_invalid" && details.isOver()) {
        return details.expire();
      }
      if (!result.ok) return report(result.error.code);
      setNotice(null);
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
  const errorText: Partial<Record<NoticeCode, string>> = {
    captcha_required: copy.captchaRequired,
    captcha_failed: copy.captchaFailed,
    phone_already_verified: copy.phoneAlreadyVerified,
    code_rate_limited: copy.rateLimited,
    code_verify_limited: copy.verifyLimited,
    code_provider_limited: copy.providerLimited,
    sign_in_unavailable: copy.failed,
    // A check under way may still sign the person in.
    code_expired:
      work === "verify" ? undefined : phone ? copy.phoneCodeExpired : copy.emailCodeExpired,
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
              details.typeCode(westernDigits(event.target.value).replace(/\D/g, "").slice(0, 6));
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
              unavailable={resendLabel ?? (busy && work !== "resend" ? copy.resend : undefined)}
              onClick={() => send(true)}
            >
              {copy.resend}
            </Button>
            <Button
              kind="quiet"
              unavailable={busy ? changeRecipient : undefined}
              onClick={() => {
                details.changeRecipient();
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
              details.typeRecipient(event.target.value);
              setNotice(null);
            }}
          />
          <Button type="submit" busy={work === "send"} unavailable={resendLabel}>
            {copy.sendCode}
          </Button>
        </>
      )}
      {open && captchaSiteKey && !seconds && (
        <CodeCaptcha
          key={captchaCycle}
          siteKey={captchaSiteKey}
          scriptAttempt={scriptAttempt}
          onScriptError={scriptError}
          onToken={captchaReady}
          onError={onError}
        />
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
