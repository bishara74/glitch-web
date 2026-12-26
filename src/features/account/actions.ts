"use server";

import { headers } from "next/headers";
import { serverEnv } from "@/lib/env";
import { fail, ok, type AppError, type Result } from "@/lib/result";
import { safePath } from "@/lib/safe-path";
import { userClient } from "@/server/db/server";
import { inAppBrowser } from "./inAppBrowser";
import { otpClientAddress } from "./otpLimits";
import { requestCode, verifyCode } from "./whatsapp";

function isEmbedded(requestHeaders: Pick<Headers, "get">) {
  return inAppBrowser(requestHeaders.get("user-agent") ?? "");
}

/**
 * Begins a Google sign-in and returns the address to send the browser to. `next` is the page to come
 * back to. Left out, or not a path of ours, it is the home page in the person's language.
 */
export async function signInWithGoogle(next?: string): Promise<Result<{ url: string }, AppError>> {
  try {
    if (isEmbedded(await headers())) return fail("sign_in_embedded");
    const callback = new URL("/auth/callback", serverEnv().NEXT_PUBLIC_SITE_URL);
    const path = safePath(next);
    if (path) callback.searchParams.set("next", path);

    const client = await userClient();
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callback.href,
        // Always ask which account: staff share the counter tablet.
        queryParams: { prompt: "select_account" },
      },
    });
    return error ? fail("sign_in_unavailable") : ok({ url: data.url });
  } catch (error) {
    console.error("Could not begin a Google sign-in:", error instanceof Error ? error.name : "");
    return fail("sign_in_unavailable");
  }
}

export async function requestWhatsAppCode(
  phone: unknown,
  captcha: unknown,
): Promise<Result<{ phone: string; challenge: string }, AppError>> {
  try {
    if (serverEnv().WHATSAPP_OTP_ENABLED !== "1") return fail("sign_in_unavailable");
    const result = await requestCode(phone, otpClientAddress(await headers()), "whatsapp", captcha);
    return result.ok
      ? ok({ phone: result.data.recipient, challenge: result.data.challenge })
      : result;
  } catch {
    return fail("sign_in_unavailable");
  }
}

export async function verifyWhatsAppCode(
  phone: unknown,
  code: unknown,
  challenge: unknown,
): Promise<Result<{ signedIn: true }, AppError>> {
  try {
    if (serverEnv().WHATSAPP_OTP_ENABLED !== "1") return fail("sign_in_unavailable");
    return await verifyCode(phone, code, challenge, otpClientAddress(await headers()), "whatsapp");
  } catch {
    return fail("sign_in_unavailable");
  }
}

export async function requestEmailCode(
  email: unknown,
  captcha: unknown,
): Promise<Result<{ email: string; challenge: string }, AppError>> {
  try {
    const result = await requestCode(email, otpClientAddress(await headers()), "email", captcha);
    return result.ok
      ? ok({ email: result.data.recipient, challenge: result.data.challenge })
      : result;
  } catch {
    return fail("sign_in_unavailable");
  }
}

export async function verifyEmailCode(
  email: unknown,
  code: unknown,
  challenge: unknown,
): Promise<Result<{ signedIn: true }, AppError>> {
  try {
    return await verifyCode(email, code, challenge, otpClientAddress(await headers()), "email");
  } catch {
    return fail("sign_in_unavailable");
  }
}
