"use server";

import { serverEnv } from "@/lib/env";
import { fail, ok, type AppError, type Result } from "@/lib/result";
import { safePath } from "@/lib/safe-path";
import { userClient } from "@/server/db/server";

/**
 * Begins a Google sign-in and returns the address to send the browser to. `next` is the page to come
 * back to. Left out, or not a path of ours, it is the home page in the person's language.
 */
export async function signInWithGoogle(next?: string): Promise<Result<{ url: string }, AppError>> {
  try {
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
