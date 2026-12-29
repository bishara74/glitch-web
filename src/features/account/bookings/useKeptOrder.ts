"use client";

import { useState } from "react";
import type { CustomerRequest } from "@/server/booking/customer-request";
import type { ReadyBookings } from "./types";

export type Half = "upcoming" | "past";

const ids = (list: CustomerRequest[]) => list.map(({ id }) => id);

/**
 * The two halves as they are shown. New data does not move a card from under a thumb: one that was
 * cancelled or refused elsewhere keeps its place until the other half is opened and this one again,
 * and new ones join at the end. The customer's own cancel does move it, also when only a later
 * reading shows that a try without an answer was done. So does a booking whose time has passed: it
 * is not an upcoming one any more.
 */
export function useKeptOrder(
  data: ReadyBookings,
  cancelled: ReadonlySet<string>,
  tried: ReadonlySet<string>,
) {
  const [half, setHalf] = useState<Half>("upcoming");
  const [kept, setKept] = useState({ asOf: data.asOf, ids: ids(data.upcoming) });
  if (kept.asOf !== data.asOf) {
    const known = new Set(ids([...data.upcoming, ...data.past]));
    const before = kept.ids.filter((id) => known.has(id));
    const added = ids(data.upcoming).filter((id) => !before.includes(id));
    setKept({ asOf: data.asOf, ids: [...before, ...added] });
  }

  const read = [...data.upcoming, ...data.past];
  /* Cancelled by the customer here: said by the answer, or by a reading after a lost one. */
  const done = new Set([
    ...cancelled,
    ...ids(read.filter(({ id, state }) => tried.has(id) && state === "cancelled")),
  ]);
  const moved = new Set([
    ...done,
    // Its state still says confirmed; only the half it is read into says that it is over.
    ...ids(data.past.filter(({ state }) => state === "confirmed" || state === "over")),
  ]);
  const all = new Map(
    read.map((request) => [
      request.id,
      done.has(request.id)
        ? {
            ...request,
            state: "cancelled" as const,
            cancel: { state: "closed" as const, until: null },
          }
        : request,
    ]),
  );
  const pick = (id: string) => all.get(id) ?? [];
  const upcoming = kept.ids.filter((id) => !moved.has(id)).flatMap(pick);
  const shown = new Set(ids(upcoming));
  const past = [...all.values()]
    .filter(({ id }) => !shown.has(id))
    .filter(({ id }) => moved.has(id) || data.past.some((one) => one.id === id))
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  function show(next: Half) {
    setHalf(next);
    setKept({ asOf: data.asOf, ids: ids(data.upcoming) });
  }

  return { half, show, upcoming, past, done, find: (id: string) => all.get(id) };
}
