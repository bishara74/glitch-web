"use client";

import { useRef, useState } from "react";
import type { CreateBookingInput, CreateBookingResult } from "./createBookingTypes";

export type BookingChoice = Omit<CreateBookingInput, "idempotencyKey">;
export type Refused = Extract<CreateBookingResult, { ok: false }>;
export type Book = (input: CreateBookingInput) => Promise<CreateBookingResult>;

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
  /** Staff have the request. */
  onSent: (id: string) => void;
}

/**
 * Sends the choice to staff. One choice has one key, so that a second press after a lost answer
 * finds the first request instead of making another. A refusal lasts until the choice changes.
 */
export function useBookingRequest({ choice, book, onSent }: Options) {
  const signature = choice ? signatureOf(choice) : "";
  const [isSending, setSending] = useState(false);
  const [answer, setAnswer] = useState<(Refused & { signature: string }) | null>(null);
  if (answer && answer.signature !== signature) setAnswer(null);
  const made = useRef<{ signature: string; key: string }>(null);
  const busy = useRef(false);

  async function send() {
    if (!choice || busy.current) return;
    busy.current = true;
    if (made.current?.signature !== signature) {
      made.current = { signature, key: crypto.randomUUID() };
    }
    setSending(true);
    setAnswer(null);
    let result: CreateBookingResult;
    try {
      result = await book({ ...choice, idempotencyKey: made.current.key });
    } catch {
      // The connection was lost, maybe after the request had arrived.
      result = { ok: false, reason: "unavailable", stations: [] };
    }
    busy.current = false;
    setSending(false);
    if (result.ok) {
      made.current = null;
      onSent(result.id);
      return;
    }
    if (result.reason === "key_reused") made.current = null;
    setAnswer({ ...result, signature });
  }

  const refused = answer?.signature === signature ? answer : null;
  /* The request may be there, holding these very stations: they must not count against it. */
  const isUnsure = refused?.reason === "unavailable";
  return {
    send,
    isSending,
    refused,
    isUnsure,
    /** The selection stays as it is, whatever the map now says about it. */
    isHeld: isSending || refused !== null,
    refusedStations: refused && aboutStations.includes(refused.reason) ? refused.stations : [],
    /** Forgets a refusal when the sheet closes. An unanswered request is kept for another try. */
    forget: () => setAnswer((now) => (now?.reason === "unavailable" ? now : null)),
  };
}
