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
): Promise<Result<{ phone: string }, AppError>> {
  try {
    const request = await headers();
    if (isEmbedded(request)) return fail("sign_in_embedded");
    return await requestCode(phone, otpClientAddress(request));
  } catch {
    return fail("sign_in_unavailable");
  }
}

export async function verifyWhatsAppCode(
  phone: unknown,
  code: unknown,
): Promise<Result<{ signedIn: true }, AppError>> {
  try {
    const request = await headers();
    if (isEmbedded(request)) return fail("sign_in_embedded");
    return await verifyCode(phone, code, otpClientAddress(request));
  } catch {
    return fail("sign_in_unavailable");
  }
}
