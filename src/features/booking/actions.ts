"use server";

import { setTimeout as wait } from "node:timers/promises";
import { headers } from "next/headers";
import { z } from "zod";
import { otpClientAddress } from "@/features/account/otpLimits";
import { countRequest, requestKey } from "@/server/booking/request-limits";
import { bookStations } from "@/server/booking/store";
import { withDeadline } from "@/server/db/deadline";
import { currentUser, userClient } from "@/server/db/server";
import type {
  CreateBookingInput,
  CreateBookingResult,
  FindRequestResult,
} from "./createBookingTypes";
import type { DetailsInput, DetailsResult, HoldResult } from "./detailsTypes";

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

const choiceText = (seats: string[], from: Date, to: Date, controllers: number | null) =>
  JSON.stringify([[...new Set(seats)].sort(), from.getTime(), to.getTime(), controllers]);
const wantedText = (input: Input) =>
  choiceText(input.stationIds, input.startsAt, input.endsAt, input.controllers);
const isSame = (earlier: NonNullable<Earlier>, input: Input) =>
  wantedText(input) ===
  choiceText(earlier.station_ids, earlier.starts_at, earlier.ends_at, earlier.controllers);

type Customer = { id: string; name: string; phone: string };

async function book(input: Input, customer: Customer, signal: AbortSignal) {
  const answer = await bookStations(
    {
      idempotencyKey: input.idempotencyKey,
      stationIds: input.stationIds,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      controllers: input.controllers ?? undefined,
      customerName: customer.name,
      customerPhone: customer.phone,
      profileId: customer.id,
    },
    signal,
  );
  return answer.ok
    ? ({ ok: true, id: answer.id } as const)
    : refuse(answer.reason, answer.stations);
}

/** The key has no booking yet, but another call with it may be making one. */
async function bookOnce(
  client: Client,
  input: Input,
  customer: Customer,
  ip: string,
  signal: AbortSignal,
): Promise<CreateBookingResult> {
  const booker = { by: "account", value: customer.id } as const;
  const key = requestKey(booker, input.idempotencyKey, wantedText(input));
  const mayTry = await key.mayTry(signal);
  // About three seconds for the other call to end.
  for (let look = 0; !(mayTry && (await key.lock(signal))); look++) {
    const twin = await readEarlier(client, customer.id, input.idempotencyKey);
    if (twin) return isSame(twin, input) ? { ok: true, id: twin.id } : refuse("key_reused");
    if (!mayTry || look === 7) return refuse("unavailable");
    await wait(400, undefined, { signal });
  }
  try {
    const verdict = await key.count(ip, signal);
    if (verdict === "too_many") return refuse("too_many_requests");
    if (verdict === "unsure") return refuse("unavailable");
    const result = await book(input, customer, signal);
    // The answer is known, so a fault here must not hide it. The key then only stays suspected.
    if (!result.ok) await key.close(signal).catch(() => {});
    return result;
  } finally {
    // With its own time, because the deadline may have passed. Else the lock ends by itself.
    await key.unlock(AbortSignal.timeout(2000)).catch(() => {});
  }
}

async function request(
  input: Input,
  userId: string,
  signal: AbortSignal,
): Promise<CreateBookingResult> {
  const client = await userClient(signal);
  const [earlier, found] = await Promise.all([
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

  const { full_name: name, phone_e164: phone } = profileSchema.parse(found.data);
  if (!name || !phone) return refuse("details_needed");
  const customer = { id: userId, name, phone };
  const ip = otpClientAddress(await headers());
  if (!ip) throw new Error("The host did not say who is calling");
  if (!earlier) return bookOnce(client, input, customer, ip, signal);

  // Over the limit this is still true, and "too many" would hide that they have a request.
  if (!(await countRequest({ by: "account", value: userId }, ip, signal))) {
    return refuse("key_reused");
  }
  return book(input, customer, signal);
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

async function find(
  idempotencyKey: string,
  userId: string,
  signal: AbortSignal,
): Promise<FindRequestResult> {
  const client = await userClient(signal);
  const earlier = await readEarlier(client, userId, idempotencyKey);
  if (earlier) return { status: "found", id: earlier.id };
  const key = requestKey({ by: "account", value: userId }, idempotencyKey);
  if (!(await key.lock(signal))) return { status: "unavailable" };
  try {
    // A call may have ended between the look and the lock.
    const late = await readEarlier(client, userId, idempotencyKey);
    if (late) return { status: "found", id: late.id };
    return { status: (await key.mayLand(signal)) ? "unavailable" : "none" };
  } finally {
    await key.unlock(AbortSignal.timeout(2000)).catch(() => {});
  }
}

/**
 * Whether the signed-in customer's request with this key arrived. It makes nothing and counts as no
 * request. Somebody else's key looks like an unknown one.
 */
export async function findRequest(idempotencyKey: string): Promise<FindRequestResult> {
  try {
    const parsed = inputSchema.shape.idempotencyKey.safeParse(idempotencyKey);
    if (!parsed.success) return { status: "none" };
    const user = await currentUser();
    if (!user) return { status: "unavailable" };
    return await withDeadline(5000, (signal) => find(parsed.data, user.id, signal));
  } catch (error) {
    console.error("Request not looked up:", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}

/** Takes the hold, and gives the browser its secret if it has none. Call it when the screen opens. */
export async function openDetails(
  _choice: Omit<CreateBookingInput, "idempotencyKey">,
): Promise<HoldResult> {
  // Stand-in, until the server half of T-030 is here.
  return { ok: false, reason: "unavailable", stations: [] };
}

/** Releases this browser's hold. Never throws. */
export async function closeDetails(): Promise<void> {}

/** Books with the typed details, signed in or not. */
export async function bookWithDetails(_input: DetailsInput): Promise<DetailsResult> {
  // Stand-in, as above.
  return { ok: false, reason: "unavailable", stations: [] };
}
