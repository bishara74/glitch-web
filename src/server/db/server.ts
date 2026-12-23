import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import { sessionConnection } from "./connection";
import type { Database } from "./types.gen";

/**
 * A database client that acts as the signed-in person, or as a visitor. Row Level Security
 * applies. Make one per request, never one for the whole server.
 */
export async function userClient() {
  const store = await cookies();
  const { url, key, cookieOptions } = sessionConnection();
  return createServerClient<Database>(url, key, {
    cookieOptions,
    cookies: {
      getAll: () => store.getAll(),
      setAll(changes) {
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

/**
 * Who is signed in, or null. Asks Supabase whether the session still holds, so a forged cookie or a
 * removed account counts as nobody. A profile marked as deleted does too.
 */
export const currentUser = cache(async (): Promise<CurrentUser | null> => {
  const client = await userClient();
  const { data: session } = await client.auth.getUser();
  if (!session.user) return null;

  const { data, error } = await client
    .from("profiles")
    .select("id, role, locale, full_name")
    .eq("id", session.user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`Could not read the signed-in person's profile (${error.code})`);
  return data;
});
