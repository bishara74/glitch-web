"use client";

import { useState } from "react";
import type { DecisionResult } from "./decision-result";
import { inOrder } from "./requestView";
import type { BookingRequest, RequestsData } from "./requests";

type State = {
  asOf: string | null;
  cards: Map<string, BookingRequest>;
  results: Map<string, DecisionResult>;
  cleared: Set<string>;
  /** Requests that came with the latest data and were not here before. */
  arrived: { asOf: string; requests: BookingRequest[] } | null;
};

const byId = (requests: BookingRequest[]) => new Map(requests.map((one) => [one.id, one]));

function take(state: State, data: RequestsData): State {
  const cards = new Map(state.cards);
  const results = new Map(state.results);
  // A cleared card is forgotten once the data drops it, so that it shows if it waits again.
  const listed = byId(data.waiting);
  const cleared = new Set([...state.cleared].filter((id) => listed.has(id)));
  const added = data.waiting.filter((one) => !cards.has(one.id) && !cleared.has(one.id));
  for (const one of data.waiting) {
    if (cleared.has(one.id)) continue;
    cards.set(one.id, one);
    // ggLeap refused it and there is a question again, so it waits once more.
    if (results.get(one.id) === "sending") results.delete(one.id);
  }
  const arrived = state.asOf && added.length ? { asOf: data.asOf, requests: added } : state.arrived;
  return { asOf: data.asOf, cards, results, cleared, arrived };
}

/**
 * The cards on screen. A card never leaves by itself: one that was answered or ran out stays where
 * it is until staff clear it, so nothing moves under a thumb that is about to press.
 */
export function useRequestCards(data: RequestsData | null) {
  const [state, setState] = useState<State>(() => ({
    asOf: data?.asOf ?? null,
    cards: byId(data?.waiting ?? []),
    results: new Map(),
    cleared: new Set(),
    arrived: null,
  }));
  if (data && data.asOf !== state.asOf) setState(take(state, data));

  const waiting = byId(data?.waiting ?? []);
  return {
    arrived: state.arrived,
    cards: inOrder(state.cards.values()).map((card) => ({
      request: card,
      // Without data nothing is known to have changed.
      gone: data !== null && !waiting.has(card.id),
      result: state.results.get(card.id),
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
        if (waiting.has(id)) cleared.add(id);
        return { ...now, cards, cleared };
      });
    },
  };
}
