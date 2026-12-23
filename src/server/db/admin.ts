import "server-only";
import { createClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import { fetchUntil } from "./deadline";
import type { Database } from "./types.gen";

/**
 * A database client with the secret key. It passes every access rule, so check the person's role
 * before using it, and never pass it anything the browser sent without checking that too.
 * `signal` comes from `withDeadline`.
 */
export function adminClient(signal?: AbortSignal) {
  const env = serverEnv();
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    global: { fetch: fetchUntil(signal) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
