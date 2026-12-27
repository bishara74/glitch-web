import "server-only";
import { setTimeout as wait } from "node:timers/promises";
import type { CreateBookingResult, FindRequestResult } from "@/features/booking/createBookingTypes";
import type { Locale } from "@/i18n/locales";
import { addressMark, type Browser } from "./browser";
import { lockPassword } from "./login-secret";
import { readOwnBooking, wasSentSignedIn, type OwnBooking } from "./own-booking";
import { countRequest, requestKey, type Booker } from "./request-limits";
import { bookStations } from "./store";

export type RequestInput = {
  idempotencyKey: string;
  stationIds: string[];
  startsAt: Date;
  endsAt: Date;
  controllers: number | null;
};

/** Who asks: the session, the browser's secret and the address. Never something they typed. */
export type Sender = { userId: string | null; browser: Browser; ip: string };

export type RequestDetails = {
  name: string;
  /** E.164. For staff to reach them. Nothing is decided by it. */
  phone: string;
  locale: Locale;
  /** Null: they were not asked. */
  whatsapp: boolean | null;
  /** The ggLeap account to make once staff said yes. */
  login: { username: string; password: string } | null;
  /** Keeps the name, the phone and the WhatsApp answer on the account that is signed in. */
  saveOnProfile: boolean;
};

export const refuse = (
  reason: Extract<CreateBookingResult, { ok: false }>["reason"],
  stations: string[] = [],
): Extract<CreateBookingResult, { ok: false }> => ({ ok: false, reason, stations });

const choiceText = (seats: string[], from: string, to: string, controllers: number | null) =>
  JSON.stringify([[...new Set(seats)].sort(), from, to, controllers]);
const wantedText = (input: RequestInput) =>
  choiceText(
    input.stationIds,
    input.startsAt.toISOString(),
    input.endsAt.toISOString(),
    input.controllers,
  );
const isSame = (earlier: OwnBooking, input: RequestInput) =>
  wantedText(input) ===
  choiceText(earlier.station_ids, earlier.starts_at, earlier.ends_at, earlier.controllers);

export const bookerOf = ({ userId, browser }: Pick<Sender, "userId" | "browser">): Booker =>
  userId ? { by: "account", value: userId } : { by: "browser", value: browser.mark };

/** The sender's own booking with this key: the first answer was lost, or this is a second tap. */
const readEarlier = ({ userId, browser }: Sender, idempotencyKey: string, signal: AbortSignal) =>
  readOwnBooking({ userId, browser: browser.mark }, { idempotencyKey }, signal);

async function book(
  input: RequestInput,
  sender: Sender,
  details: RequestDetails,
  signal: AbortSignal,
): Promise<CreateBookingResult> {
  const { userId, browser, ip } = sender;
  const { login } = details;
  const answer = await bookStations(
    {
      idempotencyKey: input.idempotencyKey,
      stationIds: input.stationIds,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      controllers: input.controllers ?? undefined,
      customerName: details.name,
      customerPhone: details.phone,
      profileId: userId ?? undefined,
      holdKey: browser.holdKey,
      browser: browser.mark,
      address: userId ? undefined : addressMark(ip),
      locale: details.locale,
      whatsapp: details.whatsapp ?? undefined,
      login: login
        ? {
            username: login.username,
            lockedPassword: lockPassword(login.password, input.idempotencyKey),
          }
        : undefined,
      saveOnProfile: userId !== null && details.saveOnProfile,
    },
    signal,
  );
  if (answer.ok) return { ok: true, id: answer.id };
  return {
    ...refuse(answer.reason, answer.stations),
    ...(answer.waitingId && { waitingId: answer.waitingId }),
  };
}

/**
 * Leaves a mark that this browser sends the key for the account that is signed in, for when the
 * session ends before the answer comes. Null: nothing may be sent.
 */
async function markBrowser(browser: Browser, idempotencyKey: string, signal: AbortSignal) {
  const key = requestKey({ by: "browser", value: browser.mark }, idempotencyKey);
  // `findRequest` has it for a moment.
  for (let look = 0; !(await key.lock(signal)); look++) {
    if (look === 7) return null;
    await wait(200, undefined, { signal });
  }
  await key.markSent(signal).finally(() => key.unlock(AbortSignal.timeout(2000)).catch(() => {}));
  return key;
}

/** The key has no booking yet, but another call with it may be making one. */
async function bookOnce(
  input: RequestInput,
  sender: Sender,
  details: RequestDetails,
  signal: AbortSignal,
): Promise<CreateBookingResult> {
  const key = requestKey(bookerOf(sender), input.idempotencyKey, wantedText(input));
  const mayTry = await key.mayTry(signal);
  // About three seconds for the other call to end.
  for (let look = 0; !(mayTry && (await key.lock(signal))); look++) {
    const twin = await readEarlier(sender, input.idempotencyKey, signal);
    if (twin) return isSame(twin, input) ? { ok: true, id: twin.id } : refuse("key_reused");
    if (!mayTry || look === 7) return refuse("unavailable");
    await wait(400, undefined, { signal });
  }
  try {
    const verdict = await key.count(sender.ip, signal);
    if (verdict === "too_many") return refuse("too_many_requests");
    if (verdict === "unsure") return refuse("unavailable");
    const other = sender.userId
      ? await markBrowser(sender.browser, input.idempotencyKey, signal)
      : undefined;
    if (other === null) return refuse("unavailable");
    const result = await book(input, sender, details, signal);
    // The answer is known, so a fault here must not hide it. The key then only stays suspected.
    if (!result.ok) {
      await Promise.all([key.close(signal), other?.close(signal)]).catch(() => {});
    }
    return result;
  } finally {
    // With its own time, because the deadline may have passed. Else the lock ends by itself.
    await key.unlock(AbortSignal.timeout(2000)).catch(() => {});
  }
}

/**
 * Sends a request to staff, once for each key. `readDetails` answers what the customer gave, or null
 * when something is missing, and is asked only when the key has no booking yet with this choice.
 */
export async function sendRequest(
  input: RequestInput,
  sender: Sender,
  readDetails: () => Promise<RequestDetails | null>,
  signal: AbortSignal,
): Promise<CreateBookingResult> {
  const [earlier, details] = await Promise.all([
    readEarlier(sender, input.idempotencyKey, signal),
    readDetails(),
  ]);
  // Also when the name, the phone or the rules changed since.
  if (earlier && isSame(earlier, input)) return { ok: true, id: earlier.id };
  if (!details) return refuse("details_needed");
  if (!earlier) return bookOnce(input, sender, details, signal);

  // Over the limit this is still true, and "too many" would hide that they have a request.
  if (!(await countRequest(bookerOf(sender), sender.ip, signal))) return refuse("key_reused");
  return book(input, sender, details, signal);
}

/**
 * Whether a request with this key arrived. It may have been sent before they signed in, or while they
 * were. The latter is not told to whoever has the browser now, only that signing in settles it.
 */
export async function lookForRequest(
  idempotencyKey: string,
  { userId, browser }: { userId: string | null; browser: Browser | null },
  signal: AbortSignal,
): Promise<FindRequestResult> {
  const viewer = { userId, browser: browser?.mark ?? null };
  const earlier = await readOwnBooking(viewer, { idempotencyKey }, signal);
  if (earlier) return { status: "found", id: earlier.id };
  const bookers: Booker[] = [
    ...(userId ? [{ by: "account", value: userId } as const] : []),
    ...(browser ? [{ by: "browser", value: browser.mark } as const] : []),
  ];
  let mayLand = false;
  let isAccounts = false;
  for (const booker of bookers) {
    const key = requestKey(booker, idempotencyKey);
    if (!(await key.lock(signal))) return { status: "unavailable" };
    try {
      mayLand = (await key.mayLand(signal)) || mayLand;
      if (!userId) isAccounts = await key.mayLandForAccount(signal);
    } finally {
      await key.unlock(AbortSignal.timeout(2000)).catch(() => {});
    }
  }
  // A call may have ended between the first look and the locks.
  const late = await readOwnBooking(viewer, { idempotencyKey }, signal);
  if (late) return { status: "found", id: late.id };
  if (!userId && browser && !isAccounts) {
    isAccounts = await wasSentSignedIn(browser.mark, idempotencyKey, signal);
  }
  if (isAccounts) return { status: "unavailable", signIn: true };
  return { status: mayLand ? "unavailable" : "none" };
}
