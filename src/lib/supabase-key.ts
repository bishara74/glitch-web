import { z } from "zod";

// Also loaded by next.config.ts, so nothing here may need Next.js or `server-only`.

const secretPayload = z.object({ role: z.literal("service_role") });

function isServiceRolePayload(part: string): boolean {
  try {
    const payload: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return secretPayload.safeParse(payload).success;
  } catch {
    return false; // Not a part of a JWT.
  }
}

/**
 * True when the text holds an `sb_secret_…` key or an old-style one, a JWT with the
 * role `service_role`. It looks anywhere in the text, because people paste keys with
 * their quotes or with the whole `NAME=value` line.
 */
export function isSupabaseSecret(text: string): boolean {
  if (text.includes("sb_secret_")) return true;
  return (text.match(/[\w-]+/g) ?? []).some(isServiceRolePayload);
}

/**
 * Stops a build that would copy a secret key into the browser's code. A missing
 * key is fine here: `env.public.ts` reports it when a page uses it.
 */
export function refuseSecretKeyInBrowser(publishableKey: string | undefined): void {
  if (publishableKey === undefined || !isSupabaseSecret(publishableKey)) return;
  throw new Error(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a secret key, and the browser would receive it. " +
      "Put the publishable key there instead.",
  );
}
