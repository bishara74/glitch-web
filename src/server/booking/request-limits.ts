import "server-only";
import { createHmac } from "node:crypto";
import { addressForLimit } from "@/features/account/otpLimits";
import { serverEnv } from "@/lib/env";
import { adminClient } from "@/server/db/admin";

const WINDOW = "10 minutes";
const PER_CUSTOMER = 5;
/** Higher, because everybody in the center has the same address, and so do many phones. */
const PER_ADDRESS = 60;
// Counted apart for guests and for accounts, so that guests never stop who is signed in.
/**
 * How often the details screen may ask for a hold. More than a request, because looking around and
 * coming back is normal, and `max_guests_per_address` limits what can be held.
 */
const OPENED_PER_CUSTOMER = 20;
const OPENED_PER_ADDRESS = 120;
/** How often one address may look a booking up by its code, so that codes can't be tried out. */
const CODES_PER_ADDRESS = 120;
/** How often one customer may cancel, in an hour. */
const CANCELS_PER_CUSTOMER = 10;
/** With one idempotency key, whatever became of them. */
const TRIES_PER_KEY = 10;
/**
 * How long a call to `book_stations` may still land after it was marked: 8 seconds until our own
 * deadline ends the call, 10 for a free connection of the Data API, and 8 until Postgres stops the
 * statement, waits for locks included. That last one is Supabase's `statement_timeout` for the role
 * `authenticator`, which `service_role` has no other value for.
 */
const CAN_LAND = "30 seconds";

/** Who the requests are counted for: an account, or the mark of a browser without one. */
export type Booker = { by: "account" | "browser"; value: string };

type Scope =
  | Booker["by"]
  | "ip"
  | "ip-guest"
  | "opened"
  | "opened-ip"
  | "opened-ip-guest"
  | "tries"
  | "code-ip"
  | "cancel"
  | "lock"
  | "open"
  | "open-account"
  | "counted";

/** The table of limits never holds a phone or an address, only what our secret makes of them. */
function limitKey(scope: Scope, value: string): string {
  const digest = createHmac("sha256", serverEnv().JOB_SECRET)
    .update(`booking:${scope}\0${value}`)
    .digest("hex");
  return `booking:${scope}:${digest}`;
}

/** True when there was room for it. Throws when the database gives no answer. */
async function hit(
  signal: AbortSignal,
  p_key: string,
  p_limit: number,
  p_window = WINDOW,
): Promise<boolean> {
  const { data } = await adminClient(signal)
    .rpc("hit_rate_limit", { p_key, p_limit, p_window })
    // A second try would count twice.
    .retry(false)
    .throwOnError();
  if (typeof data !== "boolean") throw new Error("No answer about the limit");
  return data;
}

/** Forgets every hit of this key. */
const clear = (signal: AbortSignal, key: string) => hit(signal, key, 0, "0 seconds");

/** Whether a call left this mark while it could still land. */
async function isMarked(signal: AbortSignal, key: string): Promise<boolean> {
  if (!(await hit(signal, key, 1, CAN_LAND))) return true;
  // Looking marked it.
  await clear(signal, key);
  return false;
}

/**
 * Counts one booking request, and says whether it is within the limits. Throws when they can't be
 * read. The customer comes first: one who is over their own limit uses up nothing of the address.
 */
export async function countRequest(
  booker: Booker,
  ip: string,
  signal: AbortSignal,
): Promise<boolean> {
  return (
    (await hit(signal, limitKey(booker.by, booker.value), PER_CUSTOMER)) &&
    (await hit(
      signal,
      limitKey(booker.by === "account" ? "ip" : "ip-guest", addressForLimit(ip)),
      PER_ADDRESS,
    ))
  );
}

/** Counts one opening of the details screen, apart from the requests. */
export async function countOpening(
  { userId, browser, ip }: { userId: string | null; browser: { mark: string }; ip: string },
  signal: AbortSignal,
): Promise<boolean> {
  return (
    (await hit(signal, limitKey("opened", userId ?? browser.mark), OPENED_PER_CUSTOMER)) &&
    (await hit(
      signal,
      limitKey(userId ? "opened-ip" : "opened-ip-guest", addressForLimit(ip)),
      OPENED_PER_ADDRESS,
    ))
  );
}

/** Counts one lookup by a booking's code. */
export function countCodeLookup(ip: string, signal: AbortSignal): Promise<boolean> {
  return hit(signal, limitKey("code-ip", addressForLimit(ip)), CODES_PER_ADDRESS);
}

/** Counts one try to cancel, whatever becomes of it. */
export function countCancel({ by, value }: Booker, signal: AbortSignal): Promise<boolean> {
  const key = limitKey("cancel", JSON.stringify([by, value]));
  return hit(signal, key, CANCELS_PER_CUSTOMER, "1 hour");
}

/**
 * What is remembered about one idempotency key of one booker, so that nobody whose
 * request may be on its way hears that it was not sent. All of it is in the table of limits:
 *
 * - `tries`: how often the key was used.
 * - `lock`: one call at a time works with the key, so that those below can be read and changed.
 * - `open`: a call with this key went to `book_stations`, and no clear no came back. Only as long as it may still land.
 * - `openAccount`: that call was for the account that was signed in, and this booker is its browser.
 * - `counted`: this key with this very choice is counted already.
 */
export function requestKey(booker: Booker, idempotencyKey: string, choice = "") {
  const id = JSON.stringify([booker.by, booker.value, idempotencyKey.toLowerCase()]);
  const lock = limitKey("lock", id);
  const open = limitKey("open", id);
  const openAccount = limitKey("open-account", id);
  const counted = limitKey("counted", JSON.stringify([id, choice]));
  let openedHere = false;

  return {
    /** False: the key was used too often. */
    mayTry: (signal: AbortSignal) => hit(signal, limitKey("tries", id), TRIES_PER_KEY),
    /** False: another call has it. It ends by itself, later than any call does. */
    lock: (signal: AbortSignal) => hit(signal, lock, 1, "10 seconds"),
    unlock: (signal: AbortSignal) => clear(signal, lock),

    /** Only with the lock. `unsure`: over the limit, but an earlier call may still land. */
    async count(ip: string, signal: AbortSignal): Promise<"go" | "too_many" | "unsure"> {
      openedHere = await hit(signal, open, 1, CAN_LAND);
      // Looking marks it too, so the mark goes again when the limit says no.
      if (!(await hit(signal, counted, 1)) || (await countRequest(booker, ip, signal))) {
        // This call may land later than the one before it. There is always room for its mark.
        if (!openedHere) await hit(signal, open, 1000, CAN_LAND);
        return "go";
      }
      await clear(signal, counted);
      if (!openedHere) return "unsure";
      await clear(signal, open);
      return "too_many";
    },

    /** Only with the lock: whether an earlier call may still land. */
    mayLand: (signal: AbortSignal) => isMarked(signal, open),
    /** Only with the lock: whether such a call was for an account. */
    mayLandForAccount: (signal: AbortSignal) => isMarked(signal, openAccount),

    /** Only with the lock: a call with this key goes out for the account signed in at this browser. */
    async markSent(signal: AbortSignal): Promise<void> {
      openedHere = await hit(signal, open, 1, CAN_LAND);
      if (!openedHere) await hit(signal, open, 1000, CAN_LAND);
      await hit(signal, openAccount, 1000, CAN_LAND);
    },

    /** Only with the lock, after a clear no. An earlier call without an answer stays open. */
    async close(signal: AbortSignal): Promise<void> {
      if (openedHere) await Promise.all([clear(signal, open), clear(signal, openAccount)]);
    },
  };
}
