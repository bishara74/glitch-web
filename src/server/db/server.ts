import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { sessionConnection } from "./connection";
import { AuthUnavailableError, guardSession, withDeadline } from "./deadline";
import { isGoogleSession } from "./google-session";
import type { Database } from "./types.gen";

/**
 * A database client that acts as the signed-in person, or as a visitor. Row Level Security
 * applies. Make one per request, never one for the whole server. `signal` comes from `withDeadline`.
 */
export async function userClient(signal?: AbortSignal) {
  // The library reads the clock, which Next.js allows only once there is a request.
  await connection();
  const store = await cookies();
  const { url, key, cookieOptions } = sessionConnection();
  const guard = guardSession(signal);
  return createServerClient<Database>(url, key, {
    cookieOptions,
    global: { fetch: guard.fetch },
    cookies: {
      getAll: () => store.getAll(),
      setAll(changes) {
        if (guard.mustKeepCookies()) return;
        try {
          for (const { name, value, options } of changes) store.set(name, value, options);
        } catch {
          // A page can't set cookies while it renders. The proxy already refreshed them.
        }
      },
    },
  });
}

export type CurrentUser = Pick<
  Database["public"]["Tables"]["profiles"]["Row"],
  "id" | "role" | "locale" | "full_name"
>;

/** Supabase looked at the session and refused it. 429 means "ask later", so it does not count. */
function isRefusal({ status = 0 }: { status?: number }): boolean {
  return status >= 400 && status < 500 && status !== 429;
}

async function askSupabase(signal: AbortSignal): Promise<CurrentUser | null> {
  const client = await userClient(signal);
  const { data: session, error: sessionError } = await client.auth.getUser();
  if (sessionError) {
    if (isRefusal(sessionError)) return null;
    throw new AuthUnavailableError("Could not check the session", { cause: sessionError });
  }

  const { data, error } = await client
    .from("profiles")
    .select("id, role, locale, full_name")
    .eq("id", session.user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new AuthUnavailableError(`Could not read the profile (${error.code})`);
  if (data && data.role !== "customer" && !(await isGoogleSession(client, session.user)))
    return null;
  return data;
}

/**
 * Who is signed in, or null when nobody is. Asks Supabase whether the session still holds, so a
 * forged cookie or a removed account counts as nobody. A profile marked as deleted does too.
 * Throws AuthUnavailableError when Supabase can't be asked: that is not the same as signed out.
 */
export const currentUser = cache(async (): Promise<CurrentUser | null> => {
  // Before the deadline starts, because a page being prerendered stops here for good.
  await connection();
  return withDeadline(3000, askSupabase);
});
