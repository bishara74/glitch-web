import "server-only";
import { z } from "zod";
import { cleanName } from "@/features/booking/detailsRules";
import type { DetailsStart } from "@/features/booking/detailsTypes";
import { withDeadline } from "@/server/db/deadline";
import { currentUser, userClient } from "@/server/db/server";

const contactRow = z.object({
  full_name: z.string().nullable(),
  phone_e164: z.string().nullable(),
  contact_phone_e164: z.string().nullable(),
  ggleap_user_uuid: z.string().nullable(),
  whatsapp_opt_in: z.boolean(),
  whatsapp_asked: z.boolean(),
});

/** What the signed-in customer's profile says about reaching them. The proven phone comes first. */
export async function readContact(userId: string, signal: AbortSignal) {
  const client = await userClient(signal);
  const { data } = await client
    .from("profiles")
    .select(
      "full_name, phone_e164, contact_phone_e164, ggleap_user_uuid, whatsapp_opt_in, whatsapp_asked",
    )
    .eq("id", userId)
    .single()
    .throwOnError();
  const row = contactRow.parse(data);
  return {
    /** Google and older pages gave names as they were. Null: nothing to see in it. */
    name: cleanName(row.full_name ?? "") || null,
    phone: row.phone_e164 ?? row.contact_phone_e164,
    needsLogin: row.ggleap_user_uuid === null,
    /** Null: they were never asked. */
    whatsapp: row.whatsapp_asked || row.whatsapp_opt_in ? row.whatsapp_opt_in : null,
  };
}

/** The email address or the phone of the session. */
async function readLabel(signal: AbortSignal): Promise<string> {
  const { data, error } = await (await userClient(signal)).auth.getUser();
  if (error) throw error;
  const { email, phone } = data.user;
  return email || (phone ? `+${phone.replace(/^\+/, "")}` : "");
}

/** Who the details screen is for. It never throws. */
export async function detailsStart(): Promise<DetailsStart> {
  const unsure: DetailsStart = { signedIn: null, needsLogin: true, unsure: true };
  // Not inside the try: a page being prerendered stops here.
  const user = await currentUser().catch((error: unknown) => {
    if (error instanceof Error && error.name === "AuthUnavailableError") return "unsure" as const;
    throw error;
  });
  if (!user) return { signedIn: null, needsLogin: true };
  if (user === "unsure") return unsure;
  try {
    return await withDeadline(4000, async (signal) => {
      const [{ needsLogin, name, phone }, label] = await Promise.all([
        readContact(user.id, signal),
        readLabel(signal),
      ]);
      return { signedIn: { id: user.id, label, name, phone }, needsLogin };
    });
  } catch (error) {
    // Never the message: it can repeat a name or a phone.
    console.error("Details not read:", error instanceof Error ? error.name : "unknown");
    return unsure;
  }
}
