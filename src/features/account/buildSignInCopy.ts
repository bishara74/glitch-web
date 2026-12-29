import type { SignInCopy } from "./signInCopy";

const keys = [
  "welcome",
  "myBookings",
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
  "emailCodeExpired",
  "phoneCodeExpired",
  "rateLimited",
  "verifyLimited",
  "providerLimited",
  "browserTitle",
  "browserMenu",
  "browserChoose",
  "browserCopy",
] as const satisfies readonly (keyof SignInCopy)[];

type Key = (typeof keys)[number] | "resendCountdown";
type Translate = (key: Key, values?: { seconds: string }) => string;

/** The sign-in sheet's words, from the `signIn` messages. */
export function signInCopy(t: Translate): SignInCopy {
  return {
    ...(Object.fromEntries(keys.map((key) => [key, t(key)])) as Omit<
      SignInCopy,
      "resendCountdown"
    >),
    resendCountdown: t("resendCountdown", { seconds: "{seconds}" }),
  };
}
