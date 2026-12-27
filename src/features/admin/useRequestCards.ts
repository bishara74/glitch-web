"use client";

import { useState } from "react";
import type { DecisionResult } from "./decision-result";
import { inOrder, isFinal } from "./requestView";
import type { BookingRequest, DecidedRequest, RequestsData } from "./requests";

type State = {
  asOf: string | null;
  cards: Map<string, BookingRequest>;
  results: Map<string, DecisionResult>;
  /** What the latest data says still waits. */
  listed: Set<string>;
  /** How those that stopped waiting ended, kept when the recent list drops them. */
  outcomes: Map<string, DecidedRequest["outcome"]>;
  cleared: Set<string>;
  /** Requests that came with the latest data and were not here before. */
  arrived: { asOf: string; requests: BookingRequest[] } | null;
};

const byId = (requests: BookingRequest[]) => new Map(requests.map((one) => [one.id, one]));
const ids = (requests: BookingRequest[]) => new Set(requests.map((one) => one.id));

function take(state: State, data: RequestsData): State {
  const cards = new Map(state.cards);
  const results = new Map(state.results);
  // A cleared card is forgotten once the data drops it, so that it shows if it waits again.
  const listed = ids(data.waiting);
  const outcomes = new Map(state.outcomes);
  const cleared = new Set([...state.cleared].filter((id) => listed.has(id)));
  const added = data.waiting.filter((one) => !cards.has(one.id) && !cleared.has(one.id));
  // A card keeps the place where it was first seen; new ones go to the end.
  for (const one of inOrder(data.waiting)) {
    if (cleared.has(one.id)) continue;
    cards.set(one.id, one);
    outcomes.delete(one.id);
    // It waits again, so what ended it before no longer holds. One whose time ran out is listed
    // a little longer, and that is not waiting again.
    const result = results.get(one.id);
    const ranOut = result === "expired" && Date.parse(one.expiresAt) <= Date.parse(data.asOf);
    if (isFinal(result) && !ranOut) results.delete(one.id);
  }
  for (const one of data.recent) {
    if (cards.has(one.id) && !listed.has(one.id)) outcomes.set(one.id, one.outcome);
  }
  const arrived = state.asOf && added.length ? { asOf: data.asOf, requests: added } : state.arrived;
  return { asOf: data.asOf, cards, results, listed, outcomes, cleared, arrived };
}

/**
 * The cards on screen. A card never leaves by itself: one that was answered or ran out stays where
 * it is until staff clear it, so nothing moves under a thumb that is about to press.
 */
export function useRequestCards(data: RequestsData | null) {
  const [state, setState] = useState<State>(() => ({
    asOf: data?.asOf ?? null,
    cards: byId(inOrder(data?.waiting ?? [])),
    results: new Map(),
    listed: ids(data?.waiting ?? []),
    outcomes: new Map(),
    cleared: new Set(),
    arrived: null,
  }));
  if (data && data.asOf !== state.asOf) setState(take(state, data));

  return {
    arrived: state.arrived,
    cards: [...state.cards.values()].map((card) => ({
      request: card,
      gone: !state.listed.has(card.id),
      result: state.results.get(card.id),
      outcome: state.outcomes.get(card.id),
    })),
    setResult(id: string, result: DecisionResult | null) {
      setState((now) => {
        const results = new Map(now.results);
        if (result) results.set(id, result);
        else results.delete(id);
        return { ...now, results };
      });
    },
    clear(id: string) {
      setState((now) => {
        const cards = new Map(now.cards);
        cards.delete(id);
        // Only one the data still lists has to be kept from coming straight back.
        const cleared = new Set(now.cleared);
        if (now.listed.has(id)) cleared.add(id);
        return { ...now, cards, cleared };
      });
    },
  };
}
