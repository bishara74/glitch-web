import "server-only";
import type { User } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import { adminClient } from "./admin";
import { withDeadline } from "./deadline";

/**
 * Makes a person on the OWNER_EMAILS list an owner. Never takes a role away.
 * Pass only a user that Supabase itself just returned: its email decides.
 * Never throws: the sign-in itself worked, so it goes on, and the next one tries again.
 */
export async function promoteListedOwner(user: User): Promise<void> {
  const email = user.email?.toLowerCase();
  if (!email || !user.email_confirmed_at || !serverEnv().OWNER_EMAILS.includes(email)) return;

  try {
    const { error } = await withDeadline(3000, async (signal) =>
      adminClient(signal)
        .from("profiles")
        .update({ role: "owner" })
        .eq("id", user.id)
        .neq("role", "owner")
        .is("deleted_at", null),
    );
    if (error) console.error(`Could not make a listed person an owner (${error.code})`);
  } catch {
    console.error("Could not make a listed person an owner: Supabase did not answer");
  }
}
