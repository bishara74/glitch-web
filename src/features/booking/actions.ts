"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";
import { normalizeCodePhone } from "@/features/account/codeRecipient";
import { otpClientAddress } from "@/features/account/otpLimits";
import { defaultLocale, isLocale, localeCookieName, type Locale } from "@/i18n/locales";
import { addressMark, rememberBrowser, thisBrowser } from "@/server/booking/browser";
import { readContact } from "@/server/booking/details";
import { lookForRequest, refuse, sendRequest, type Sender } from "@/server/booking/request";
import { countOpening } from "@/server/booking/request-limits";
import { holdStations, releaseHold } from "@/server/booking/store";
import { withDeadline } from "@/server/db/deadline";
import { currentUser } from "@/server/db/server";
import type {
  CreateBookingInput,
  CreateBookingResult,
  FindRequestResult,
} from "./createBookingTypes";
import { checkDetails, cleanName } from "./detailsRules";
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
const choiceSchema = inputSchema.omit({ idempotencyKey: true });

/** What is wrong with a text is for `checkDetails`, which says at which field. */
const typed = z.string().max(1000);
const detailsSchema = inputSchema.extend({
  name: typed,
  phone: typed,
  whatsapp: z.boolean(),
  login: z.strictObject({ username: typed, password: typed }).nullable(),
  locale: z.enum(["ar", "en"]),
  account: z.uuid().nullish(),
});

/** Never the message: Postgres can repeat a name or a phone in it. */
const report = (what: string, error: unknown) =>
  console.error(what, error instanceof Error ? error.name : "unknown");

/** Who is asking. It gives the browser its secret before anything is sent. */
async function readSender(userId: string | null): Promise<Sender> {
  const ip = otpClientAddress(await headers());
  if (!ip) throw new Error("The host did not say who is calling");
  return { userId, browser: await rememberBrowser(), ip };
}

/** The language of the page that called: actions are not told. */
async function pageLocale(): Promise<Locale> {
  const from = (await headers()).get("referer") ?? "";
  const first = URL.canParse(from) ? (new URL(from).pathname.split("/")[1] ?? "") : "";
  if (isLocale(first)) return first;
  const chosen = (await cookies()).get(localeCookieName)?.value ?? "";
  return isLocale(chosen) ? chosen : defaultLocale;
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
    const [sender, locale] = await Promise.all([readSender(user.id), pageLocale()]);
    return await withDeadline(8000, (signal) => {
      const readDetails = async () => {
        const { name, phone, whatsapp } = await readContact(user.id, signal);
        if (!name || !phone) return null;
        return { name, phone, whatsapp, locale, login: null, saveOnProfile: false };
      };
      return sendRequest(parsed.data, sender, readDetails, signal);
    });
  } catch (error) {
    report("Request not made:", error);
    return refuse("unavailable");
  }
}

/**
 * Whether the browser sent our cookie. If not it gets one now, for the next press. Until it comes
 * back nothing may be held or sent: nobody could tell later whose it was.
 */
async function hasCookie(): Promise<boolean> {
  const known = await thisBrowser();
  if (!known) await rememberBrowser();
  return known !== null;
}

/** Books with the typed details, signed in or not. */
export async function bookWithDetails(input: DetailsInput): Promise<DetailsResult> {
  try {
    const parsed = detailsSchema.safeParse(input);
    if (!parsed.success) return refuse("invalid");
    if (!(await hasCookie())) return refuse("cookies_needed");
    const { name, phone, whatsapp, login, locale, account, ...choice } = parsed.data;
    const user = await currentUser();
    // The details on the screen may be somebody else's. Without a session they are a guest's.
    if (user && account !== undefined && account !== user.id) {
      return { ok: false, reason: "account_changed", stations: [] };
    }
    const sender = await readSender(user?.id ?? null);
    return await withDeadline(8000, async (signal) => {
      const needsLogin = user ? (await readContact(user.id, signal)).needsLogin : true;
      const fields = checkDetails({ name, phone, login }, needsLogin);
      if (fields.length > 0) return { ok: false, reason: "invalid_details", fields, stations: [] };
      const details = {
        name: cleanName(name),
        phone: normalizeCodePhone(phone),
        locale,
        whatsapp,
        login: needsLogin ? login : null,
        saveOnProfile: true,
      };
      const result = await sendRequest(choice, sender, async () => details, signal);
      // The rest was checked above: only a name that starts with a booking's code is left.
      if (!result.ok && result.reason === "invalid_customer") {
        return { ok: false, reason: "invalid_details", fields: ["name"], stations: [] };
      }
      return result;
    });
  } catch (error) {
    report("Request not made:", error);
    return refuse("unavailable");
  }
}

/** Takes the hold. Call it when the screen opens. */
export async function openDetails(
  choice: Omit<CreateBookingInput, "idempotencyKey">,
): Promise<HoldResult> {
  try {
    const parsed = choiceSchema.safeParse(choice);
    if (!parsed.success) return refuse("invalid");
    if (!(await hasCookie())) return refuse("cookies_needed");
    const user = await currentUser();
    const sender = await readSender(user?.id ?? null);
    return await withDeadline(8000, async (signal) => {
      const { userId, browser, ip } = sender;
      if (!(await countOpening(sender, signal))) return refuse("too_many_requests");
      // The controllers are chosen, but nothing is held by them.
      const { stationIds, startsAt, endsAt } = parsed.data;
      const answer = await holdStations(
        {
          stationIds,
          startsAt,
          endsAt,
          holdKey: browser.holdKey,
          browser: browser.mark,
          profileId: userId ?? undefined,
          address: userId ? undefined : addressMark(ip),
        },
        signal,
      );
      if (answer.ok) return { ok: true, expiresAt: answer.expiresAt.toISOString() };
      return {
        ...refuse(answer.reason, answer.stations),
        ...(answer.waitingId && { waitingId: answer.waitingId }),
      };
    });
  } catch (error) {
    report("Seats not held:", error);
    return refuse("unavailable");
  }
}

/** Releases this browser's hold. Never throws. */
export async function closeDetails(): Promise<void> {
  try {
    const browser = await thisBrowser();
    if (browser) await withDeadline(5000, (signal) => releaseHold(browser.holdKey, signal));
  } catch (error) {
    // It ends by itself.
    report("Hold not released:", error);
  }
}

/**
 * Whether the customer's request with this key arrived: the account's, or this browser's. It makes
 * nothing and counts as no request. Somebody else's key looks like an unknown one.
 */
export async function findRequest(idempotencyKey: string): Promise<FindRequestResult> {
  try {
    const parsed = inputSchema.shape.idempotencyKey.safeParse(idempotencyKey);
    if (!parsed.success) return { status: "none" };
    const [user, browser] = await Promise.all([currentUser(), thisBrowser()]);
    if (!user && !browser) {
      // With a cookie the next press gets a real answer, so this one never stays the last.
      await rememberBrowser();
      return { status: "unavailable" };
    }
    const viewer = { userId: user?.id ?? null, browser };
    return await withDeadline(5000, (signal) => lookForRequest(parsed.data, viewer, signal));
  } catch (error) {
    report("Request not looked up:", error);
    return { status: "unavailable" };
  }
}
