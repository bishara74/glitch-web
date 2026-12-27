"use client";

import { useEffect, useEffectEvent, useState, type RefObject } from "react";
import type { HoldResult } from "./detailsTypes";
import { holding, released } from "./ownHold";
import { type BookingChoice, readUnanswered } from "./unanswered";

type Refusal = Extract<HoldResult, { ok: false }>;

export interface HoldActions {
  open: (choice: BookingChoice) => Promise<HoldResult>;
  close: () => Promise<void>;
}

interface Options extends HoldActions {
  choice: BookingChoice;
  /** Asked again when this changes: a signed-in customer has other limits. */
  signedInAs: string | undefined;
  /** The booking was made: it took the hold's place. */
  isSent: RefObject<boolean>;
}

const same = (a: BookingChoice, b: BookingChoice) => JSON.stringify(a) === JSON.stringify(b);

/** Holds the seats while the details are typed, and lets them go on leaving. */
export function useDetailsHold(options: Options) {
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [wanted] = useState(options.choice);

  const take = useEffectEvent(async (isStale: () => boolean) => {
    // A request for these seats may already have arrived, and be what holds them.
    const earlier = readUnanswered();
    if (earlier && same(earlier.choice, wanted)) return;
    holding(wanted);
    const answer = await options.open(wanted).catch(() => null);
    // Not knowing is said by nobody: the press on Confirm tells.
    if (isStale() || !answer || (!answer.ok && answer.reason === "unavailable")) return;
    setRefusal(answer.ok ? null : answer);
  });
  const letGo = useEffectEvent(() => {
    if (options.isSent.current) return;
    void options
      .close()
      .catch(() => {})
      .finally(released);
  });

  useEffect(() => {
    let stale = false;
    void take(() => stale);
    return () => {
      stale = true;
      letGo();
    };
  }, [options.signedInAs, wanted]);

  return { refusal, forget: () => setRefusal(null) };
}
