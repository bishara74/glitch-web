import "server-only";
import { createHmac } from "node:crypto";
import { createClient, type User } from "@supabase/supabase-js";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { fail, ok, type AppError, type Result } from "@/lib/result";
import { adminClient } from "@/server/db/admin";
import { sessionConnection } from "@/server/db/connection";
import { fetchUntil, withDeadline } from "@/server/db/deadline";
import { promoteListedOwner } from "@/server/db/owners";
import { userClient } from "@/server/db/server";
import type { Database } from "@/server/db/types.gen";

const westernDigits = (text: string) =>
  text.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15));

const e164 = z.string().regex(/^\+[1-9]\d{6,14}$/);

const phoneInput = z
  .string()
  .max(64)
  .transform((text) => {
    const phone = westernDigits(text).replace(/[\s()-]/g, "");
    if (/^05\d{8}$/.test(phone)) {
      // Jawwal and Ooredoo use 059 and 056. Other local 05 numbers use +972.
      const country = /^05[69]/.test(phone) ? "+970" : "+972";
      return country + phone.slice(1);
    }
    return phone;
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

/** The DB limiter receives the same private key for every spelling of a given number. */
function limitKey(phone: string) {
  return `whatsapp-otp:${createHmac("sha256", serverEnv().JOB_SECRET).update(phone).digest("hex")}`;
}

/** OTPs must be sent on WhatsApp and only after the shared database permits the request. */
export async function requestCode(input: unknown): Promise<Result<{ phone: string }, AppError>> {
  const parsed = phoneInput.safeParse(input);
  if (!parsed.success) return fail("phone_invalid");
  const phone = parsed.data;
  return withDeadline(10_000, async (signal) => {
    const limit = await adminClient(signal).rpc("hit_rate_limit", {
      p_key: limitKey(phone),
      p_limit: 3,
      p_window: "10 minutes",
    });
    signal.throwIfAborted();
    if (limit.error || typeof limit.data !== "boolean") return fail("sign_in_unavailable");
    if (!limit.data) return fail("code_rate_limited");

    const client = await userClient(signal);
    signal.throwIfAborted();
    const { error } = await client.auth.signInWithOtp({ phone, options: { channel: "whatsapp" } });
    if (error) return fail(error.status === 429 ? "code_rate_limited" : "sign_in_unavailable");
    return ok({ phone });
  });
}

/** Verify without cookies first, so a profile conflict cannot leave a signed-in session behind. */
async function verify(inputPhone: string, token: string, signal: AbortSignal) {
  const { url, key } = sessionConnection();
  const client = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchUntil(signal) },
  });
  // Supabase's verification type for a phone OTP is `sms`, including those sent on WhatsApp.
  return client.auth.verifyOtp({ phone: inputPhone, token, type: "sms" });
}

export async function verifyCode(
  inputPhone: unknown,
  inputCode: unknown,
): Promise<Result<{ signedIn: true }, AppError>> {
  const phone = phoneInput.safeParse(inputPhone);
  if (!phone.success) return fail("phone_invalid");
  const token = codeInput.safeParse(inputCode);
  if (!token.success) return fail("code_invalid");

  const verified = await withDeadline<Result<User, AppError>>(10_000, async (signal) => {
    const { data, error } = await verify(phone.data, token.data, signal);
    signal.throwIfAborted();
    if (error) {
      if (error.status === 429) return fail("code_rate_limited");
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
