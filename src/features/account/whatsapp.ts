import "server-only";
import { createClient, type AuthError, type User } from "@supabase/supabase-js";
import { z } from "zod";
import { fail, ok, type AppError, type Result } from "@/lib/result";
import { adminClient } from "@/server/db/admin";
import { sessionConnection } from "@/server/db/connection";
import { fetchUntil, withDeadline } from "@/server/db/deadline";
import { promoteListedOwner } from "@/server/db/owners";
import { userClient } from "@/server/db/server";
import type { Database } from "@/server/db/types.gen";
import { OTP_DEADLINE_MS, otpLimits } from "./otpLimits";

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
  .refine((phone) => !/^\+(970|972)/.test(phone) || /^\+(970|972)5\d{8}$/.test(phone));

const codeInput = z
  .string()
  .max(16)
  .transform((text) => westernDigits(text.trim()))
  .pipe(z.string().regex(/^\d{6}$/));

const verifiedPhone = z.object({
  id: z.uuid(),
  phone: z
    .string()
    .transform((phone) => (phone.startsWith("+") ? phone : `+${phone}`))
    .pipe(e164),
  phone_confirmed_at: z.iso.datetime({ offset: true }),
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

function rejectedBeforeDelivery(error: AuthError) {
  // These Auth rejections happen before dispatch. A timeout, 5xx or the generic sms_send_failed
  // can follow a provider request whose delivery outcome is unknown.
  const status = error.status ?? 0;
  return (
    status >= 400 &&
    status < 500 &&
    (providerLimited(error) ||
      error.code === "phone_provider_disabled" ||
      error.code === "otp_disabled" ||
      error.code === "validation_failed" ||
      error.code === "captcha_failed" ||
      error.code === "signup_disabled")
  );
}

/** OTPs must be sent on WhatsApp and only after the shared database permits the request. */
export async function requestCode(
  input: unknown,
  ip: string | undefined,
): Promise<Result<{ phone: string }, AppError>> {
  const parsed = phoneInput.safeParse(input);
  if (!parsed.success) return fail("phone_invalid");
  if (ip === undefined) return fail("sign_in_unavailable");
  const phone = parsed.data;
  return withDeadline(OTP_DEADLINE_MS, async (signal) => {
    const limits = otpLimits(signal);
    if (!(await limits.sendFrom(ip))) return fail("code_rate_limited");
    const client = otpClient(signal);
    const releaseDelivery = await limits.reserveDelivery(phone);
    if (!releaseDelivery) return fail("code_rate_limited");
    signal.throwIfAborted();
    const { error } = await client.auth.signInWithOtp({ phone, options: { channel: "whatsapp" } });
    signal.throwIfAborted();
    if (error) {
      if (rejectedBeforeDelivery(error)) await releaseDelivery();
      return fail(providerLimited(error) ? "code_provider_limited" : "sign_in_unavailable");
    }
    return ok({ phone });
  });
}

/** Keep OTP requests stateless until verification and the profile update have both worked. */
function otpClient(signal: AbortSignal) {
  const { url, key } = sessionConnection();
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchUntil(signal) },
  });
}

export async function verifyCode(
  inputPhone: unknown,
  inputCode: unknown,
  ip: string | undefined,
): Promise<Result<{ signedIn: true }, AppError>> {
  const phone = phoneInput.safeParse(inputPhone);
  if (!phone.success) return fail("phone_invalid");
  const token = codeInput.safeParse(inputCode);
  if (!token.success) return fail("code_invalid");
  if (ip === undefined) return fail("sign_in_unavailable");

  const verified = await withDeadline<Result<User, AppError>>(OTP_DEADLINE_MS, async (signal) => {
    if (!(await otpLimits(signal).verify(phone.data, ip))) return fail("code_verify_limited");
    // Supabase uses `sms` for checking a phone OTP, including one sent on WhatsApp.
    const { data, error } = await otpClient(signal).auth.verifyOtp({
      phone: phone.data,
      token: token.data,
      type: "sms",
    });
    signal.throwIfAborted();
    if (error) {
      if (providerLimited(error)) return fail("code_provider_limited");
      return fail(
        error.code === "otp_expired" || error.status === 403 || error.status === 400
          ? "code_invalid"
          : "sign_in_unavailable",
      );
    }
    const user = verifiedPhone.safeParse(data.user);
    const session = verifiedSession.safeParse(data.session);
    if (!data.user || !user.success || !session.success || user.data.phone !== phone.data)
      return fail("sign_in_unavailable");

    // The number and identity come only from Supabase Auth's answer. A unique-phone conflict or
    // deleted profile must fail, without touching the other profile or minting a browser session.
    const profile = await adminClient(signal)
      .from("profiles")
      .update({
        phone_e164: user.data.phone,
        phone_verified_at: user.data.phone_confirmed_at,
      })
      .eq("id", user.data.id)
      .is("deleted_at", null)
      .select("id")
      .single();
    signal.throwIfAborted();
    if (profile.error || profile.data?.id !== user.data.id) return fail("sign_in_unavailable");

    const browser = await userClient(signal);
    signal.throwIfAborted();
    const signedIn = await browser.auth.setSession(session.data);
    if (signedIn.error || !signedIn.data.session) return fail("sign_in_unavailable");
    return ok(data.user);
  });
  if (!verified.ok) return verified;
  // As with Google, a confirmed email on the owners list is promoted after sign-in succeeds.
  await promoteListedOwner(verified.data);
  return ok({ signedIn: true });
}
