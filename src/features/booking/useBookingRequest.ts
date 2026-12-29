"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { askStaff, isOnTheWay, settle, settledAfter, signatureOf } from "./askStaff";
import type { CreateBookingInput, FindRequestResult } from "./createBookingTypes";
import type { DetailsResult } from "./detailsTypes";
import { type BookingChoice, keepUnanswered, readUnanswered, type Unanswered } from "./unanswered";
import { useIsGone } from "./useIsGone";
import { useSettling } from "./useSettling";

export type { BookingChoice };
type Failed = Extract<DetailsResult, { ok: false }>;
export type Refused =
  | Failed
  /** `checking`: nothing was sent, because an earlier request may have arrived. */
  /** `signIn`: the earlier request was sent signed in, and only signing in finds it. */
  | { ok: false; reason: "checking"; stations: Failed["stations"]; signIn?: true }
  /** Found by looking, with nothing pressed: there is none. */
  | { ok: false; reason: "not_arrived"; stations: Failed["stations"] }
  /** It arrived, but something else is being chosen now: it can be opened. */
  | { ok: false; reason: "arrived_earlier"; stations: Failed["stations"]; waitingId: string };
export type Book = (input: CreateBookingInput) => Promise<DetailsResult>;
export type Find = (idempotencyKey: string) => Promise<FindRequestResult>;

/** The refusals that are about particular stations: those then show as taken. */
const aboutStations: Refused["reason"][] = [
  "station_taken",
  "station_in_use",
  "station_unavailable",
];

/** The sentences about a request that may be there, or was; they outlast the sheet. */
export const aboutArrival: Refused["reason"][] = [
  "unavailable",
  "checking",
  "not_arrived",
  "arrived_earlier",
];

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
  /** Nothing is being chosen, so a request found to have arrived may be opened at once. */
  isIdle?: boolean;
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
 * a different one is sent. While one is unanswered it also looks by itself; nothing is ever sent
 * without a press. A refusal lasts until the choice changes.
 */
export function useBookingRequest(options: Options) {
  const { choice, find, onSent } = options;
  const signature = choice ? signatureOf(choice) : "";
  const [isSending, setSending] = useState(false);
  const [answer, setAnswer] = useState<(Refused & { signature: string }) | null>(null);
  if (answer && answer.signature !== signature) setAnswer(null);
  /* A request that arrived while something else was being chosen. */
  const [found, setFound] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const memory = useRef(new Map<string, string>());
  /* Also in memory, for a browser that keeps nothing. */
  const unanswered = useRef<Unanswered>(null);
  const busy = useRef(false);
  const presses = useRef(0);
  /* Keys whose request is on its way to its page, or was dropped. */
  const closed = useRef(new Set<string>());
  /* A stored request that was on its way to its page when this one was left is settled again. */
  const isGone = useIsGone(() => closed.current.delete(readUnanswered()?.key ?? ""));
  /* What the page shows now, for answers that come by themselves. */
  const latest = useRef({ signature, isIdle: false, onSent });
  useLayoutEffect(() => {
    latest.current = { signature, isIdle: options.isIdle ?? false, onSent };
  });

  const keys = (): KeyStore => options.keys ?? memory.current;
  const held = () => unanswered.current ?? readUnanswered();
  function keep(request: Unanswered | null) {
    unanswered.current = request;
    keepUnanswered(request);
  }

  /** Leaves for the request's page. Its key stays stored until the page is really opened. */
  function open(key: string, id: string, isEarlier: boolean) {
    // After leaving, nobody is moved: the stored key lets the next opening find it.
    if (isGone.current || closed.current.has(key)) return;
    closed.current.add(key);
    unanswered.current = null;
    keys().clear();
    setAnswer(null);
    setFound(null);
    latest.current.onSent(id, isEarlier);
  }

  /** An answer nobody pressed for: opened, unless something else is being chosen. */
  function arrived(key: string, id: string, asked: string) {
    if (isGone.current || closed.current.has(key)) return;
    const { signature: now, isIdle } = latest.current;
    if (now === asked || isIdle) return open(key, id, false);
    setAnswer(null);
    setFound(id);
  }

  async function check(): Promise<boolean> {
    const request = held();
    if (!request || closed.current.has(request.key)) return false;
    if (busy.current) return true;
    const asked = signatureOf(request.choice);
    const said = (next: Refused) => ({ ...next, signature: latest.current.signature });
    const unsure: Refused = { ok: false, reason: "unavailable", stations: [] };
    if (asked === latest.current.signature) setAnswer((now) => now ?? said(unsure));
    if (!navigator.onLine || document.visibilityState !== "visible") return false;
    const press = presses.current;
    // Judged as of the asking: the answer can take long, and a call end meanwhile.
    const isOld = !isOnTheWay(request.key) && Date.now() - request.at >= settledAfter;
    const result = await settle(find, request.key);
    if (isGone.current) return false;
    // A press since then has its own answer coming.
    if (press !== presses.current || busy.current || held()?.key !== request.key) return true;
    if (result.status === "found") {
      arrived(request.key, result.id, asked);
      return false;
    }
    if (result.status === "none" && isOld) {
      keep(null);
      setAnswer(said({ ok: false, reason: "not_arrived", stations: [] }));
      return false;
    }
    if (result.status === "unavailable" && result.signIn && asked === latest.current.signature) {
      setAnswer(said({ ok: false, reason: "checking", stations: [], signIn: true }));
    }
    return true;
  }
  useSettling(round, check);

  async function send() {
    if (!choice || busy.current) return;
    busy.current = true;
    presses.current += 1;
    setSending(true);
    setAnswer(null);
    setFound(null);
    const outcome = await askStaff(choice, {
      book: options.book,
      find,
      keys: keys(),
      held,
      keep,
      onNeedsDetails:
        options.onNeedsDetails && (() => void (isGone.current || options.onNeedsDetails?.())),
      onLate: (key, id) => {
        if (id !== null) arrived(key, id, signatureOf(choice));
        // Now that the call has ended, "there is none" can be believed: look again.
        else setRound((n) => n + 1);
      },
    });
    busy.current = false;
    setSending(false);
    if ("id" in outcome) return open(outcome.key, outcome.id, outcome.isEarlier);
    const { refused } = outcome;
    if (!refused) return;
    // The first answer may have come in late, while a second press was on its way.
    if (closed.current.has(held()?.key ?? "")) return;
    setAnswer({ ...refused, signature });
    if (refused.reason === "unavailable" || refused.reason === "checking") setRound((n) => n + 1);
  }

  /** Lets go of everything about earlier presses: they were somebody else's. */
  function drop() {
    const request = held();
    if (request) closed.current.add(request.key);
    presses.current += 1;
    keep(null);
    keys().clear();
    setAnswer(null);
    setFound(null);
  }

  const mine = answer?.signature === signature ? answer : null;
  const offered: Refused | null = found
    ? { ok: false, reason: "arrived_earlier", stations: [], waitingId: found }
    : null;
  /* A request may be there, holding these very stations: they must not count against it. */
  const isUnsure = mine?.reason === "unavailable" || mine?.reason === "checking";
  return {
    send,
    drop,
    isSending,
    refused: mine ?? offered,
    isUnsure,
    /** The selection stays as it is, whatever the map now says about it. */
    isHeld: isSending || (mine !== null && mine.reason !== "not_arrived"),
    /** The stored request is for this very choice. For an effect, never for what is drawn. */
    isAwaited: () => {
      const request = held();
      return request !== null && signatureOf(request.choice) === signature;
    },
    refusedStations: mine && aboutStations.includes(mine.reason) ? mine.stations : [],
    /** Forgets a refusal when the sheet closes. What is known about an arrival stays said. */
    forget: () => setAnswer((now) => (now && aboutArrival.includes(now.reason) ? now : null)),
  };
}
