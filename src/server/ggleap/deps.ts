import type { Log } from "./log";
import type { GgleapStore } from "./store";

/** Everything the client needs from outside. Tests bring their own clock and the fake ggLeap. */
export type GgleapDeps = {
  baseUrl: string;
  authToken: string;
  store: GgleapStore;
  fetch: (request: Request) => Promise<Response>;
  log: Log;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** Runs `fire` after `ms`, unless the returned function is called first. */
  startTimer: (ms: number, fire: () => void) => () => void;
  /** From 0 up to 1. */
  random: () => number;
};

/** Waits, or ends early when the caller gives up. */
export async function sleepUntil(
  deps: Pick<GgleapDeps, "sleep">,
  ms: number,
  signal?: AbortSignal,
): Promise<void> {
  if (!signal) return deps.sleep(ms);
  if (signal.aborted) return;
  let stop: () => void = () => undefined;
  const stopped = new Promise<void>((resolve) => {
    stop = resolve;
    signal.addEventListener("abort", stop, { once: true });
  });
  await Promise.race([deps.sleep(ms), stopped]);
  signal.removeEventListener("abort", stop);
}

export const realTime: Pick<GgleapDeps, "now" | "sleep" | "startTimer" | "random"> = {
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  startTimer: (ms, fire) => {
    const timer = setTimeout(fire, ms);
    return () => clearTimeout(timer);
  },
  random: Math.random,
};
