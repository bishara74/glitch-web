import "server-only";
import { z } from "zod";
import { requestRefusals } from "@/features/admin/decision-result";
import { adminClient } from "@/server/db/admin";
import { bookingStatuses } from "./answers";

const time = z.iso.datetime({ offset: true }).transform((text) => new Date(text).toISOString());
export const loginStates = ["waiting", "preparing", "ready", "name_taken", "failed"] as const;

/** One booking, as `private.shown_booking` in 0015_visits.sql writes it. */
const shownBooking = z.object({
  id: z.uuid(),
  code: z.string(),
  status: z.enum(bookingStatuses),
  refusal_reason: z.enum(requestRefusals).nullable(),
  device: z.enum(["pc", "ps5", "race"]),
  station_ids: z.array(z.string()).min(1),
  starts_at: time,
  ends_at: time,
  controllers: z.int().nullable(),
  request_expires_at: time.nullable(),
  login: z.object({ username: z.string(), state: z.enum(loginStates) }).nullable(),
  cancel: z.object({ state: z.enum(["open", "too_late", "closed"]), until: time.nullable() }),
  late_minutes: z.int().nullable(),
});
export type OwnBooking = z.output<typeof shownBooking>;

const ownBookings = z.object({
  cutoff_minutes: z.int(),
  upcoming: z.array(shownBooking),
  past: z.array(shownBooking),
});
export type OwnBookings = z.output<typeof ownBookings>;

/** Whose bookings these may be: the account's, and those this browser made without an account. */
export type Viewer = { userId: string | null; browser: string | null };

/** Null for somebody else's booking, as for one that does not exist. Being staff changes nothing. */
export async function readOwnBooking(
  { userId, browser }: Viewer,
  which: { id: string } | { idempotencyKey: string },
  signal: AbortSignal,
): Promise<OwnBooking | null> {
  if (!userId && !browser) return null;
  const { data } = await adminClient(signal)
    .rpc("own_booking", {
      // The generated types don't know that these take null.
      p_profile_id: userId as string,
      p_browser: browser as string,
      ...("id" in which ? { p_id: which.id } : { p_idempotency_key: which.idempotencyKey }),
    })
    .throwOnError();
  return shownBooking.nullable().parse(data);
}

/** All bookings that `readOwnBooking` would give: what is to come, and the 50 latest of the rest. */
export async function readOwnBookings(
  { userId, browser }: Viewer,
  signal: AbortSignal,
): Promise<OwnBookings> {
  const { data } = await adminClient(signal)
    .rpc("own_bookings", {
      // The generated types don't know that these take null.
      p_profile_id: userId as string,
      p_browser: browser as string,
    })
    .throwOnError();
  return ownBookings.parse(data);
}

/** The id of the booking with this code. It says nothing about who may see it: ask `own_booking`. */
export async function findIdByCode(code: string, signal: AbortSignal): Promise<string | null> {
  const { data } = await adminClient(signal)
    .from("bookings")
    .select("id")
    .eq("code", code)
    .maybeSingle()
    .throwOnError();
  return z.object({ id: z.uuid() }).nullable().parse(data)?.id ?? null;
}

/** Whether this browser sent this key for an account, and staff or the center still have the booking. */
export async function wasSentSignedIn(
  browser: string,
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<boolean> {
  const { data } = await adminClient(signal)
    .rpc("sent_signed_in", { p_browser: browser, p_idempotency_key: idempotencyKey })
    .throwOnError();
  return z.boolean().parse(data);
}
