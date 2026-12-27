import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SignInLauncher } from "@/features/account/SignInLauncher";
import type { SignInCopy } from "@/features/account/signInCopy";
import { Link } from "@/i18n/navigation";
import { serverEnv } from "@/lib/env";
import { currentUser } from "@/server/db/server";
import { AccountIcon } from "./icons";
import { LanguageSwitch } from "./LanguageSwitch";
import { Logo } from "./Logo";
import { SiteLinks } from "./SiteLinks";

const accountControlClass =
  "edge grid min-h-11 min-w-11 place-items-center bg-surface-raised lg:type-text lg:bg-transparent lg:px-4.5 lg:inset-ring lg:inset-ring-line lg:hover:text-amber";

async function AccountControl({
  account,
  label,
  copy,
}: {
  account: string;
  label: string;
  copy: SignInCopy;
}) {
  const user = await currentUser().catch(() => null);
  return (
    <SignInLauncher
      account={account}
      label={label}
      copy={copy}
      className={accountControlClass}
      signedIn={Boolean(user)}
      captchaSiteKey={serverEnv().TURNSTILE_SITE_KEY}
      whatsappEnabled={serverEnv().WHATSAPP_OTP_ENABLED === "1"}
    />
  );
}

/**
 * Phone: the mark, the language and the account. From `lg` up: the wordmark, the pages, the
 * language and "Sign in", as in Main-phone.dc.html and Desktop.dc.html.
 */
export async function SiteHeader() {
  const [locale, t, s] = await Promise.all([
    getLocale(),
    getTranslations("nav"),
    getTranslations("signIn"),
  ]);
  const copy: SignInCopy = {
    welcome: s("welcome"),
    close: s("close"),
    whatsapp: s("whatsapp"),
    google: s("google"),
    emailCode: s("emailCode"),
    email: s("email"),
    sendCode: s("sendCode"),
    back: s("back"),
    changeEmail: s("changeEmail"),
    emailInvalid: s("emailInvalid"),
    captchaRequired: s("captchaRequired"),
    captchaFailed: s("captchaFailed"),
    phoneAlreadyVerified: s("phoneAlreadyVerified"),
    phone: s("phone"),
    phoneHint: s("phoneHint"),
    code: s("code"),
    emailCodeSent: s("emailCodeSent"),
    phoneCodeSent: s("phoneCodeSent"),
    verify: s("verify"),
    resend: s("resend"),
    resendCountdown: s("resendCountdown", { seconds: "{seconds}" }),
    changeNumber: s("changeNumber"),
    sending: s("sending"),
    verifying: s("verifying"),
    returning: s("returning"),
    failed: s("failed"),
    signedIn: s("signedIn"),
    phoneInvalid: s("phoneInvalid"),
    codeInvalid: s("codeInvalid"),
    rateLimited: s("rateLimited"),
    verifyLimited: s("verifyLimited"),
    providerLimited: s("providerLimited"),
    browserTitle: s("browserTitle"),
    browserMenu: s("browserMenu"),
    browserChoose: s("browserChoose"),
    browserCopy: s("browserCopy"),
  };
  const account = t("account");
  const label = t("signIn");
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 pt-3 lg:py-4.5">
      <Link href="/" className="-m-1 p-1 lg:-my-2 lg:py-2">
        <Logo locale={locale} name={t("home")} />
      </Link>
      <nav aria-label={t("label")} className="flex flex-wrap items-center gap-2 lg:gap-7">
        <SiteLinks
          links={[
            { href: "/", label: t("book") },
            { href: "/rewards", label: t("rewards") },
            { href: "/visit", label: t("visit") },
          ]}
        />
        <LanguageSwitch />
        <Suspense
          fallback={
            <button
              type="button"
              disabled
              aria-busy="true"
              aria-haspopup="dialog"
              className={accountControlClass}
            >
              <AccountIcon className="lg:hidden" />
              <span className="sr-only lg:hidden">{account}</span>
              <span className="max-lg:hidden">{label}</span>
            </button>
          }
        >
          <AccountControl account={account} label={label} copy={copy} />
        </Suspense>
      </nav>
    </header>
  );
}
