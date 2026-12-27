import type { SignInCopy } from "./signInCopy";

type Translate = (key: string, values?: Record<string, string>) => string;

const keys = [
  "welcome",
  "close",
  "whatsapp",
  "google",
  "emailCode",
  "email",
  "sendCode",
  "back",
  "changeEmail",
  "emailInvalid",
  "captchaRequired",
  "captchaFailed",
  "phoneAlreadyVerified",
  "phone",
  "phoneHint",
  "code",
  "emailCodeSent",
  "phoneCodeSent",
  "verify",
  "resend",
  "changeNumber",
  "sending",
  "verifying",
  "returning",
  "failed",
  "signedIn",
  "phoneInvalid",
  "codeInvalid",
  "rateLimited",
  "verifyLimited",
  "providerLimited",
  "browserTitle",
  "browserMenu",
  "browserChoose",
  "browserCopy",
] as const satisfies readonly (keyof SignInCopy)[];

/** The sign-in sheet's words, from the `signIn` messages. */
export function signInCopy(t: Translate): SignInCopy {
  return {
    ...(Object.fromEntries(keys.map((key) => [key, t(key)])) as Omit<SignInCopy, "resendCountdown">),
    resendCountdown: t("resendCountdown", { seconds: "{seconds}" }),
  };
}
