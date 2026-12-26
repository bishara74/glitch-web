import "server-only";
import { z } from "zod";
import { adminClient } from "@/server/db/admin";

const conflictProfile = z.object({ id: z.uuid(), phone_verified_at: z.string().nullable() });

/** Resolve only an actual uniqueness collision, and only after Auth has verified this phone. */
export async function recordVerifiedPhone(
  id: string,
  phone: string,
  verifiedAt: string,
  signal: AbortSignal,
) {
  const client = adminClient(signal);
  const stamp = () =>
    client
      .from("profiles")
      .update({ phone_e164: phone, phone_verified_at: verifiedAt })
      .eq("id", id)
      .eq("role", "customer")
      .is("deleted_at", null)
      .select("id")
      .single();
  const findConflict = async () => {
    const { data, error } = await client
      .from("profiles")
      .select("id,phone_verified_at")
      .eq("phone_e164", phone)
      .neq("id", id)
      .maybeSingle();
    signal.throwIfAborted();
    return error ? undefined : conflictProfile.safeParse(data).data;
  };

  const first = await stamp();
  signal.throwIfAborted();
  if (!first.error && first.data?.id === id) return "verified";
  if (first.error?.code !== "23505") return "sign_in_unavailable";

  const other = await findConflict();
  if (other?.phone_verified_at) return "phone_already_verified";
  if (other) {
    // The displaced value must still be the same unverified phone when the update acquires the row.
    const { error } = await client
      .from("profiles")
      .update({ phone_e164: null })
      .eq("id", other.id)
      .eq("phone_e164", phone)
      .is("phone_verified_at", null);
    signal.throwIfAborted();
    if (error) return "sign_in_unavailable";
  }
  // Uniqueness arbitrates a concurrent claim. Never clear a second row after retrying.
  const retry = await stamp();
  signal.throwIfAborted();
  if (!retry.error && retry.data?.id === id) return "verified";
  if (retry.error?.code === "23505" && (await findConflict())?.phone_verified_at)
    return "phone_already_verified";
  return "sign_in_unavailable";
}
