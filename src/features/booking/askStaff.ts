import type { FindRequestResult } from "./createBookingTypes";
import type { DetailsResult } from "./detailsTypes";
import type { BookingChoice, Unanswered } from "./unanswered";
import type { Book, Find, KeyStore, Refused } from "./useBookingRequest";

/** A call that far back is no longer on its way in, so "there is none" can be believed. */
export const settledAfter = 10_000;
/** The server gives up after 8 seconds. A call that takes this long has most likely been cut. */
export const answerWithin = 15_000;

export const signatureOf = ({ stationIds, startsAt, endsAt, controllers }: BookingChoice) =>
  [[...stationIds].sort().join(), startsAt, endsAt, controllers].join("|");

const noAnswer: DetailsResult = { ok: false, reason: "unavailable", stations: [] };

export type Outcome =
  /** `isEarlier`: an earlier request had arrived, and this press sent nothing. */
  | { key: string; id: string; isEarlier: boolean }
  /** Null: the details are asked for elsewhere. */
  | { refused: Refused | null };

interface Asking {
  book: Book;
  find: Find;
  keys: KeyStore;
  held: () => Unanswered | null;
  keep: (request: Unanswered | null) => void;
  onNeedsDetails?: () => void;
  /** The end of a call whose press had already counted as unanswered; an id when it was `ok`. */
  onLate: (key: string, id: string | null) => void;
}

/* Calls of this page that have not ended, by key. Next.js runs server actions one after another,
   so a call can wait to be sent at all: until it ends, "there is none" says nothing about it. */
const onTheWay = new Map<string, number>();
export const isOnTheWay = (key: string) => onTheWay.has(key);

function track(key: string, call: Promise<DetailsResult>) {
  onTheWay.set(key, (onTheWay.get(key) ?? 0) + 1);
  return call.finally(() => {
    const left = (onTheWay.get(key) ?? 1) - 1;
    if (left > 0) onTheWay.set(key, left);
    else onTheWay.delete(key);
  });
}

/** What became of an earlier request with this key. */
export async function settle(find: Find, key: string): Promise<FindRequestResult> {
  try {
    return await find(key);
  } catch {
    return { status: "unavailable" };
  }
}

/** The press counts as unanswered when nothing comes back, also when the connection is lost. */
function bookWithin(call: Promise<DetailsResult>, onLate: (id: string | null) => void) {
  return new Promise<DetailsResult>((done) => {
    let isLate = false;
    const timer = window.setTimeout(() => {
      isLate = true;
      done(noAnswer);
    }, answerWithin);
    const settled = (result: DetailsResult) => {
      window.clearTimeout(timer);
      if (!isLate) done(result);
      else onLate(result.ok ? result.id : null);
    };
    call.then(settled, () => settled(noAnswer));
  });
}

/** Nothing was sent: the answer while an earlier request may be there. */
function stillChecking(earlier: FindRequestResult): Outcome {
  const signIn = earlier.status === "unavailable" ? earlier.signIn : undefined;
  return {
    refused: { ok: false, reason: "checking", stations: [], ...(signIn && { signIn }) },
  };
}

/** One press. */
export async function askStaff(wanted: BookingChoice, asking: Asking): Promise<Outcome> {
  const { book, find, keys, keep, onNeedsDetails } = asking;
  const signature = signatureOf(wanted);
  const held = asking.held();
  const isRetry = held !== null && signatureOf(held.choice) === signature;
  if (held && !isRetry) {
    // The first call can still be on its way in, before the server knows of its key.
    const isRecent = isOnTheWay(held.key) || Date.now() - held.at < settledAfter;
    const earlier = await settle(find, held.key);
    const isTooSoon = earlier.status === "none" && isRecent;
    if (earlier.status === "unavailable" || isTooSoon) return stillChecking(earlier);
    if (earlier.status === "found") return { key: held.key, id: earlier.id, isEarlier: true };
    keep(null);
  }
  const key = (isRetry ? held.key : keys.get(signature)) ?? crypto.randomUUID();
  keys.set(signature, key);
  keep({ key, at: Date.now(), choice: wanted });
  const call = track(
    key,
    Promise.resolve().then(() => book({ ...wanted, idempotencyKey: key })),
  );
  const result = await bookWithin(call, (id) => asking.onLate(key, id));
  if (result.ok) return { key, id: result.id, isEarlier: false };
  /* The key has a request that is not this one: maybe this customer's own, sent before a
     session ended. It is dropped only when there is none to be found. */
  if (result.reason === "key_reused") {
    const earlier = await settle(find, key);
    if (earlier.status === "found") return { key, id: earlier.id, isEarlier: true };
    if (earlier.status === "unavailable") return stillChecking(earlier);
    keys.delete(signature);
  }
  // Another account is signed in now: the key is not for it.
  if (result.reason === "account_changed") keys.delete(signature);
  // Signed out, or with a field to fix, a second try says nothing about the first one.
  const saysNothing = ["sign_in_needed", "invalid_details", "cookies_needed"].includes(
    result.reason,
  );
  const stillOpen = result.reason === "unavailable" || (isRetry && saysNothing);
  if (!stillOpen && !isOnTheWay(key)) keep(null);
  const needsDetails = result.reason === "sign_in_needed" || result.reason === "details_needed";
  if (needsDetails && onNeedsDetails) {
    onNeedsDetails();
    return { refused: null };
  }
  return { refused: result };
}
