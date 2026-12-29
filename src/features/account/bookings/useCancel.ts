"use client";

import { useRef, useState } from "react";
import type { Cancel, CancelResult, Problem } from "./types";

/** An answer later than this is treated as none: the customer should not wait and wonder. */
export const answerWithinMs = 15_000;

const without = <T>(set: ReadonlySet<T>, value: T) => new Set([...set].filter((v) => v !== value));

/** Sends a cancel, and remembers how each one stands. */
export function useCancel(cancel: Cancel, refresh: (() => void) | undefined) {
  const busy = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [tried, setTried] = useState<ReadonlySet<string>>(new Set());
  const [cancelled, setCancelled] = useState<ReadonlySet<string>>(new Set());
  const [problems, setProblems] = useState<ReadonlyMap<string, Problem>>(new Map());

  function problem(id: string, value: Problem | null) {
    setProblems((before) => {
      const after = new Map(before);
      if (value) after.set(id, value);
      else after.delete(id);
      return after;
    });
  }

  function settle(id: string, result: CancelResult) {
    if (result.ok) {
      setCancelled((before) => new Set(before).add(id));
      problem(id, null);
    } else {
      // "unavailable" does not say whether it was done before it failed.
      problem(id, result.reason === "unavailable" ? "unknown" : result.reason);
    }
    refresh?.();
  }

  async function send(id: string) {
    if (busy.current.has(id)) return;
    busy.current.add(id);
    setTried((before) => new Set(before).add(id));
    setPending((before) => new Set(before).add(id));
    problem(id, null);
    const done = () => {
      busy.current.delete(id);
      setPending((before) => without(before, id));
    };
    const answer = cancel(id);
    let timer: number | undefined;
    const late = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => resolve(null), answerWithinMs);
    });
    try {
      const result = await Promise.race([answer, late]);
      if (result) {
        settle(id, result);
      } else {
        problem(id, "unknown");
        refresh?.();
        // A late answer still counts.
        void answer.then(
          (value) => settle(id, value),
          () => {},
        );
      }
    } catch {
      problem(id, "unknown");
      refresh?.();
    } finally {
      window.clearTimeout(timer);
      done();
    }
  }

  return { pending, tried, cancelled, problems, send };
}
