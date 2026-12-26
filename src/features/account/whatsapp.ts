import "server-only";
import { createClient, type AuthError } from "@supabase/supabase-js";
import { isIP } from "node:net";
import { after } from "next/server";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { fail, ok, type AppError, type Result } from "@/lib/result";
import { adminClient } from "@/server/db/admin";
import { fetchUntil, withDeadline } from "@/server/db/deadline";
import { userClient } from "@/server/db/server";
import type { Database } from "@/server/db/types.gen";
import { checkChallenge, issueChallenge } from "./otpChallenge";
import { verifyCaptcha } from "./otpCaptcha";
import { OTP_DEADLINE_MS, otpLimits, type OtpMethod } from "./otpLimits";
import { recordVerifiedPhone } from "./verifiedPhone";

const westernDigits = (text: string) =>
  text.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15));

const e164 = z.string().regex(/^\+[1-9]\d{6,14}$/);

const phoneInput = z
  .string()
  .max(64)
  .transform((text) => {
    const phone = westernDigits(text).replace(/[\s()\p{Bidi_Control}-]/gu, "");
    if (/^05\d{8}$/.test(phone)) {
      // Jawwal and Ooredoo use 059 and 056. Other local 05 numbers use +972.
      const country = /^05[69]/.test(phone) ? "+970" : "+972";
      return country + phone.slice(1);
    }
    const international = phone.replace(/^00/, "+");
    return international
      .replace(/^\+?(970|972)0?(5\d{8})$/, "+$1$2")
      .replace(/^\+972(5[69]\d{7})$/, "+970$1");
  })
  .pipe(e164)
  .refine((phone) => /^\+(970|972)5\d{8}$/.test(phone));

const codeInput = z
  .string()
  .max(16)
  .transform((text) => westernDigits(text.trim()))
  .pipe(z.string().regex(/^\d{6}$/));

const emailInput = z.string().max(320).trim().toLowerCase().pipe(z.email().max(254));
const captchaInput = z
  .string()
  .max(4096)
  .trim()
  .min(1)
  .regex(/^[\x21-\x7e]+$/);
const confirmedAt = z.iso.datetime({ offset: true });

const verifiedPhone = z.object({
  id: z.uuid(),
  phone: z
    .string()
    .transform((phone) => (phone.startsWith("+") ? phone : `+${phone}`))
    .pipe(e164),
  phone_confirmed_at: confirmedAt,
});

const verifiedSession = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
});

function providerLimited(error: AuthError) {
  return (
    error.status === 429 ||
    error.code === "over_request_rate_limit" ||
    error.code === "over_sms_send_rate_limit"
  );
}

const providerCodes = new Set([
  "captcha_failed",
  "email_provider_disabled",
  "phone_provider_disabled",
  "otp_disabled",
  "over_request_rate_limit",
  "over_email_send_rate_limit",
  "over_sms_send_rate_limit",
  "sms_send_failed",
  "otp_expired",
  "validation_failed",
  "unexpected_failure",
]);

function logProviderError(error: unknown) {
  const code = z.object({ code: z.string() }).safeParse(error).data?.code;
  console.warn("OTP provider failure", code && providerCodes.has(code) ? code : "unknown");
}

export async function requestCode(
  input: unknown,
  ip: string | undefined,
  method: OtpMethod,
  captcha: unknown,
): Promise<Result<{ recipient: string; challenge: string }, AppError>> {
  const parsed = (method === "email" ? emailInput : phoneInput).safeParse(input);
  if (!parsed.success) return fail(method === "email" ? "email_invalid" : "phone_invalid");
  const token = captchaInput.safeParse(captcha);
  if (!token.success) return fail("captcha_required");
  if (ip === undefined) return fail("sign_in_unavailable");
  const recipient = parsed.data;
  return withDeadline(OTP_DEADLINE_MS, async (signal) => {
    if (!(await verifyCaptcha(token.data, ip, signal))) return fail("captcha_required");
    const limits = otpLimits(signal, method);
    if (!(await limits.sendFrom(ip))) return fail("code_rate_limited");
    if (!(await limits.reserveDelivery(recipient))) return fail("code_rate_limited");
    signal.throwIfAborted();
    // Respond before Auth is called. Keep all provider outcomes in the same app budget so
    // neither the response timing nor a subsequent send can disclose an account's status.
    after(async () => {
      await withDeadline(OTP_DEADLINE_MS, async (providerSignal) => {
        const client = otpClient(providerSignal, ip);
        const { error } = await client.auth.signInWithOtp(
          method === "email"
            ? { email: recipient, options: { shouldCreateUser: true, captchaToken: token.data } }
            : { phone: recipient, options: { channel: "whatsapp", captchaToken: token.data } },
        );
        if (error) logProviderError(error);
      }).catch(logProviderError);
    });
    return ok({ recipient, challenge: issueChallenge(method, recipient) });
  });
}

/** Keep OTP requests stateless until verification and the profile update have both worked. */
function otpClient(signal: AbortSignal, ip: string) {
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY } = serverEnv();
  return createClient<Database>(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchUntil(signal), headers: isIP(ip) ? { "Sb-Forwarded-For": ip } : {} },
  });
}

export async function verifyCode(
  inputRecipient: unknown,
  inputCode: unknown,
  inputChallenge: unknown,
  ip: string | undefined,
  method: OtpMethod,
): Promise<Result<{ signedIn: true }, AppError>> {
  const parsed = (method === "email" ? emailInput : phoneInput).safeParse(inputRecipient);
  if (!parsed.success) return fail(method === "email" ? "email_invalid" : "phone_invalid");
  const token = codeInput.safeParse(inputCode);
  if (!token.success) return fail("code_invalid");
  if (ip === undefined) return fail("sign_in_unavailable");
  const recipient = parsed.data;
  const challenge = checkChallenge(method, recipient, inputChallenge);
  if (!challenge) return fail("code_invalid");

  return withDeadline(OTP_DEADLINE_MS, async (signal) => {
    if (!(await otpLimits(signal, method).verify(recipient, ip, challenge)))
      return fail("code_verify_limited");
    // Supabase uses `sms` for checking a phone OTP, including one sent on WhatsApp.
    const { data, error } = await otpClient(signal, ip).auth.verifyOtp(
      method === "email"
        ? { email: recipient, token: token.data, type: "email" }
        : { phone: recipient, token: token.data, type: "sms" },
    );
    signal.throwIfAborted();
    if (error) {
      logProviderError(error);
      if (providerLimited(error)) return fail("code_provider_limited");
      return fail(
        error.code === "otp_expired" || error.status === 403 || error.status === 400
          ? "code_invalid"
          : "sign_in_unavailable",
      );
    }
    const user = data.user;
    const session = verifiedSession.safeParse(data.session);
    if (!user || !z.uuid().safeParse(user.id).success || !session.success)
      return fail("sign_in_unavailable");
    const authEmail = emailInput.safeParse(user.email);
    if (authEmail.success && serverEnv().OWNER_EMAILS.includes(authEmail.data))
      return fail("sign_in_unavailable");
    if (
      method === "email" &&
      (!authEmail.success ||
        authEmail.data !== recipient ||
        !confirmedAt.safeParse(user.email_confirmed_at).success)
    )
      return fail("sign_in_unavailable");

    if (method === "whatsapp") {
      const verified = verifiedPhone.safeParse(user);
      if (!verified.success || verified.data.phone !== recipient)
        return fail("sign_in_unavailable");
      const result = await recordVerifiedPhone(
        user.id,
        recipient,
        verified.data.phone_confirmed_at,
        signal,
      );
      if (result !== "verified") return fail(result);
    } else {
      const profile = await adminClient(signal)
        .from("profiles")
        .select("id")
        .eq("id", user.id)
        .eq("role", "customer")
        .is("deleted_at", null)
        .single();
      signal.throwIfAborted();
      if (profile.error || profile.data?.id !== user.id) return fail("sign_in_unavailable");
    }

    const browser = await userClient(signal);
    signal.throwIfAborted();
    const signedIn = await browser.auth.setSession(session.data);
    if (signedIn.error || !signedIn.data.session) return fail("sign_in_unavailable");
    return ok({ signedIn: true });
  });
}
