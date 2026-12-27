import "server-only";
import { isAuthError, type User } from "@supabase/supabase-js";
import { AuthUnavailableError } from "./deadline";
import type { userClient } from "./server";

/** The Google identity belongs to the current session's verified OAuth subject. */
export async function isGoogleSession(
  client: Awaited<ReturnType<typeof userClient>>,
  user: User,
  accessToken?: string,
): Promise<boolean> {
  const email = user.email?.toLowerCase();
  // The token does not say which Google account it was, so every linked one must be the person's own.
  const google = user.identities?.filter(({ provider }) => provider === "google") ?? [];
  if (
    !user.email_confirmed_at ||
    !email ||
    google.length === 0 ||
    !google.every(
      ({ identity_data }) =>
        typeof identity_data?.email === "string" && identity_data.email.toLowerCase() === email,
    )
  ) {
    return false;
  }
  try {
    const { data, error } = await client.auth.getClaims(accessToken);
    if (error) throw error;
    return (
      data?.claims.sub === user.id &&
      data.claims.amr?.some(
        (entry) => (typeof entry === "string" ? entry : entry.method) === "oauth",
      ) === true
    );
  } catch (cause) {
    // A refusal is conclusive. Rate limits and transport errors are temporary.
    const status = isAuthError(cause) ? (cause.status ?? 0) : 0;
    if (status >= 400 && status < 500 && status !== 429) return false;
    throw new AuthUnavailableError("Could not check the Google session", { cause });
  }
}
