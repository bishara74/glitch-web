"use server";

import { setTimeout as wait } from "node:timers/promises";
import { headers } from "next/headers";
import { z } from "zod";
import { otpClientAddress } from "@/features/account/otpLimits";
import { countRequest } from "@/server/booking/request-limits";
import { bookStations, type Choice } from "@/server/booking/store";
import { withDeadline } from "@/server/db/deadline";
import { currentUser, userClient } from "@/server/db/server";
import type { CreateBookingInput, CreateBookingResult } from "./createBookingTypes";

/** A moment Postgres can read. Whether it can be booked is for `book_stations`. */
const moment = z.iso
  .datetime({ offset: true })
  .max(40)
  .transform((text) => new Date(text))
  .refine((date) => date.getUTCFullYear() >= 2000 && date.getUTCFullYear() < 2100);

/** Only shape and size. The booking rules are in the database, and nowhere else. */
const inputSchema = z.strictObject({
  idempotencyKey: z.uuid(),
  stationIds: z.array(z.string().regex(/^[a-z0-9-]{1,32}$/)).max(50),
  startsAt: moment,
  endsAt: moment,
  controllers: z.int().min(0).max(99).nullable(),
});
type Input = z.output<typeof inputSchema>;

const earlierSchema = z
  .object({
    id: z.uuid(),
    station_ids: z.array(z.string()),
    starts_at: z.coerce.date(),
    ends_at: z.coerce.date(),
    controllers: z.int().nullable(),
  })
  .nullable();
type Earlier = z.output<typeof earlierSchema>;

const profileSchema = z.object({
  full_name: z.string().nullable(),
  phone_e164: z.string().nullable(),
});

type Client = Awaited<ReturnType<typeof userClient>>;

const refuse = (
  reason: Extract<CreateBookingResult, { ok: false }>["reason"],
  stations: string[] = [],
): CreateBookingResult => ({ ok: false, reason, stations });

/** This customer's own booking with this key: the first answer was lost, or this is a second tap. */
async function readEarlier(client: Client, userId: string, key: string): Promise<Earlier> {
  const { data } = await client
    .from("bookings")
    .select("id, station_ids, starts_at, ends_at, controllers")
    .eq("idempotency_key", key)
    // Staff may read every booking, so the access rules alone are not enough.
    .eq("profile_id", userId)
    .maybeSingle()
    .throwOnError();
  return earlierSchema.parse(data);
}

function isSame(earlier: NonNullable<Earlier>, input: Input): boolean {
  const wanted = [...new Set(input.stationIds)].sort().join();
  return (
    [...earlier.station_ids].sort().join() === wanted &&
    earlier.starts_at.getTime() === input.startsAt.getTime() &&
    earlier.ends_at.getTime() === input.endsAt.getTime() &&
    earlier.controllers === input.controllers
  );
}

async function request(
  input: Input,
  userId: string,
  signal: AbortSignal,
): Promise<CreateBookingResult> {
  const client = await userClient(signal);
  const [earlier, profile] = await Promise.all([
    readEarlier(client, userId, input.idempotencyKey),
    client
      .from("profiles")
      .select("full_name, phone_e164")
      .eq("id", userId)
      .single()
      .throwOnError(),
  ]);
  // Also when the name, the phone or the rules changed since.
  if (earlier && isSame(earlier, input)) return { ok: true, id: earlier.id };

  const { full_name: customerName, phone_e164: customerPhone } = profileSchema.parse(profile.data);
  if (!customerName || !customerPhone) return refuse("details_needed");

  // With an earlier booking `book_stations` only compares, so there is nothing to count.
  if (!earlier) {
    const ip = otpClientAddress(await headers());
    if (!ip) throw new Error("The host did not say who is calling");
    if (!(await countRequest({ by: "account", value: userId }, ip, signal))) {
      // The other tap may have used the last one, and be about to make the booking.
      await wait(400, undefined, { signal });
      const twin = await readEarlier(client, userId, input.idempotencyKey);
      return twin && isSame(twin, input) ? { ok: true, id: twin.id } : refuse("too_many_requests");
    }
  }

  const choice: Choice = input;
  const answer = await bookStations(
    {
      ...choice,
      idempotencyKey: input.idempotencyKey,
      customerName,
      customerPhone,
      profileId: userId,
      controllers: input.controllers ?? undefined,
    },
    signal,
  );
  return answer.ok ? { ok: true, id: answer.id } : refuse(answer.reason, answer.stations);
}

/**
 * Sends the signed-in customer's request to staff. `ok` means that staff have it, not that it is
 * booked: `customerRequest` says how it stands. Nothing goes to ggLeap from here.
 */
export async function createBooking(input: CreateBookingInput): Promise<CreateBookingResult> {
  try {
    // Anybody can call this with anything.
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) return refuse("invalid");
    const user = await currentUser();
    if (!user) return refuse("sign_in_needed");
    return await withDeadline(8000, (signal) => request(parsed.data, user.id, signal));
  } catch (error) {
    // Never the message: Postgres can repeat a name or a phone in it.
    console.error("Request not made:", error instanceof Error ? error.name : "unknown");
    return refuse("unavailable");
  }
}
