import { z } from "zod";

// Also loaded by next.config.ts, so nothing here may need Next.js or `server-only`.

const secretPayload = z.object({ role: z.literal("service_role") });

/** True for `sb_secret_…` keys and for old-style keys: JWTs with the role `service_role`. */
export function isSupabaseSecret(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.startsWith("sb_secret_")) return true;
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(trimmed.split(".")[1] ?? "", "base64url").toString("utf8"),
    );
    return secretPayload.safeParse(payload).success;
  } catch {
    return false; // Not a JWT.
  }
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
