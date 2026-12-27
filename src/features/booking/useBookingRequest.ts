"use client";

import { useRef, useState } from "react";
import type { CreateBookingInput, FindRequestResult } from "./createBookingTypes";
import type { DetailsResult } from "./detailsTypes";
import { type BookingChoice, keepUnanswered, readUnanswered, type Unanswered } from "./unanswered";

export type { BookingChoice };
type Failed = Extract<DetailsResult, { ok: false }>;
/** `checking`: nothing was sent, because an earlier request may have arrived. */
export type Refused =
  | Failed
  /** `signIn`: the earlier request was sent signed in, and only signing in finds it. */
  | { ok: false; reason: "checking"; stations: Failed["stations"]; signIn?: true };
export type Book = (input: CreateBookingInput) => Promise<DetailsResult>;
export type Find = (idempotencyKey: string) => Promise<FindRequestResult>;

/** A call that far back is no longer on its way in, so "there is none" can be believed. */
const settledAfter = 10_000;

/** The refusals that are about particular stations: those then show as taken. */
const aboutStations: Refused["reason"][] = [
  "station_taken",
  "station_in_use",
  "station_unavailable",
];

const signatureOf = ({ stationIds, startsAt, endsAt, controllers }: BookingChoice) =>
  [[...stationIds].sort().join(), startsAt, endsAt, controllers].join("|");

interface Options {
  /** What a press would ask for now; null while there is nothing to ask for. */
  choice: BookingChoice | null;
  book: Book;
  find: Find;
  /** Staff have a request. `isEarlier`: an earlier one, and this press sent nothing. */
  onSent: (id: string, isEarlier: boolean) => void;
  /** Book answered that it needs a name, a phone or a sign-in: they are asked for elsewhere. */
  onNeedsDetails?: () => void;
  /** The keys of earlier presses, when they have to survive leaving the page. */
  keys?: KeyStore;
}

/** One key for each choice. */
export interface KeyStore {
  get(signature: string): string | undefined;
  set(signature: string, key: string): void;
  delete(signature: string): void;
  clear(): void;
}

/**
 * Sends the choice to staff. One choice has one key, so that a second press after a lost answer
 * finds the first request instead of making another, and an unanswered request is settled before
 * a different one is sent. A refusal lasts until the choice changes.
 */
export function useBookingRequest(options: Options) {
  const { choice, book, find, onSent, onNeedsDetails } = options;
  const signature = choice ? signatureOf(choice) : "";
  const [isSending, setSending] = useState(false);
  const [answer, setAnswer] = useState<(Refused & { signature: string }) | null>(null);
  if (answer && answer.signature !== signature) setAnswer(null);
  const memory = useRef(new Map<string, string>());
  /* Also in memory, for a browser that keeps nothing. */
  const unanswered = useRef<Unanswered>(null);
  const busy = useRef(false);

  function keep(request: Unanswered | null) {
    unanswered.current = request;
    keepUnanswered(request);
  }

  /** What became of an earlier request with this key. */
  async function settle(key: string): Promise<FindRequestResult> {
    try {
      return await find(key);
    } catch {
      return { status: "unavailable" };
    }
  }

  /** Nothing was sent: the answer while an earlier request may be there. */
  function stillChecking(earlier: FindRequestResult): Refused {
    const signIn = earlier.status === "unavailable" ? earlier.signIn : undefined;
    return { ok: false, reason: "checking", stations: [], ...(signIn && { signIn }) };
  }

  function goToEarlier(id: string, keys: KeyStore): null {
    keep(null);
    keys.clear();
    onSent(id, true);
    return null;
  }

  async function ask(wanted: BookingChoice): Promise<Refused | null> {
    const keys: KeyStore = options.keys ?? memory.current;
    const held = unanswered.current ?? readUnanswered();
    const isRetry = held !== null && signatureOf(held.choice) === signature;
    if (held && !isRetry) {
      const earlier = await settle(held.key);
      // The first call can still be on its way in, before the server knows of its key.
      const isTooSoon = earlier.status === "none" && Date.now() - held.at < settledAfter;
      if (earlier.status === "unavailable" || isTooSoon) return stillChecking(earlier);
      if (earlier.status === "found") return goToEarlier(earlier.id, keys);
      keep(null);
    }
    const key = (isRetry ? held.key : keys.get(signature)) ?? crypto.randomUUID();
    keys.set(signature, key);
    keep({ key, at: Date.now(), choice: wanted });
    let result: DetailsResult;
    try {
      result = await book({ ...wanted, idempotencyKey: key });
    } catch {
      // The connection was lost, maybe after the request had arrived.
      result = { ok: false, reason: "unavailable", stations: [] };
    }
    if (result.ok) {
      keep(null);
      keys.clear();
      onSent(result.id, false);
      return null;
    }
    /* The key has a request that is not this one: maybe this customer's own, sent before a
       session ended. It is dropped only when there is none to be found. */
    if (result.reason === "key_reused") {
      const earlier = await settle(key);
      if (earlier.status === "found") return goToEarlier(earlier.id, keys);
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
    if (!stillOpen) keep(null);
    const needsDetails = result.reason === "sign_in_needed" || result.reason === "details_needed";
    if (needsDetails && onNeedsDetails) {
      onNeedsDetails();
      return null;
    }
    return result;
  }

  async function send() {
    if (!choice || busy.current) return;
    busy.current = true;
    setSending(true);
    setAnswer(null);
    const refusal = await ask(choice);
    busy.current = false;
    setSending(false);
    if (refusal) setAnswer({ ...refusal, signature });
  }

  /** Lets go of everything about earlier presses: they were somebody else's. */
  function drop() {
    keep(null);
    (options.keys ?? memory.current).clear();
    setAnswer(null);
  }

  const refused = answer?.signature === signature ? answer : null;
  /* A request may be there, holding these very stations: they must not count against it. */
  const isUnsure = refused?.reason === "unavailable" || refused?.reason === "checking";
  return {
    send,
    drop,
    isSending,
    refused,
    isUnsure,
    /** The selection stays as it is, whatever the map now says about it. */
    isHeld: isSending || refused !== null,
    refusedStations: refused && aboutStations.includes(refused.reason) ? refused.stations : [],
    /** Forgets a refusal when the sheet closes. That nobody answered stays said. */
    forget: () => setAnswer((now) => (now?.reason === "unavailable" ? now : null)),
  };
}
