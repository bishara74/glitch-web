import "server-only";
import type { User } from "@supabase/supabase-js";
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
  const { data, error } = await client.auth.getClaims(accessToken);
  return (
    !error &&
    data?.claims.sub === user.id &&
    data.claims.amr?.some(
      (entry) => (typeof entry === "string" ? entry : entry.method) === "oauth",
    ) === true
  );
}
